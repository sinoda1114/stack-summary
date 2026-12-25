import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { insertQueuedImport, updateImport } from "../../src/worker/db/imports";
import worker from "../../src/worker/index";
import { FORBIDDEN_MESSAGE } from "../../src/worker/http";
import { originMatches } from "../../src/worker/middleware/origin-check";

const TEAM_DOMAIN = "https://team.cloudflareaccess.com";
const AUDIENCE = "test-aud";
const OWNER_EMAIL = "owner@example.com";
const CERTS_URL = `${TEAM_DOMAIN}/cdn-cgi/access/certs`;
const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

let privateKey: CryptoKey;
let publicJwk: JWK;

beforeAll(async () => {
  const keys = await generateKeyPair("RS256", { extractable: true });
  privateKey = keys.privateKey;
  publicJwk = await exportJWK(keys.publicKey);
  publicJwk.kid = "test";
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";
  const original = globalThis.fetch.bind(globalThis);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === CERTS_URL) {
      return Response.json({ keys: [publicJwk] });
    }
    return original(input, init);
  });
});

afterAll(() => {
  vi.restoreAllMocks();
});

describe("取り込み API の入口", () => {
  it("Origin が違う更新は 403、空の本文は 400", async () => {
    expect(originMatches(undefined, "https://stack.example.com")).toBe(false);
    expect(originMatches("https://stack.example.com", "https://stack.example.com")).toBe(true);

    const missingOrigin = await call({
      origin: null,
      body: JSON.stringify({ text: "本文" }),
    });
    expect(missingOrigin.status).toBe(403);
    expect(await missingOrigin.json()).toEqual({
      success: false,
      data: null,
      error: { code: "forbidden", message: FORBIDDEN_MESSAGE },
    });

    const empty = await call({
      origin: "https://stack.example.com",
      body: JSON.stringify({ text: "  " }),
    });
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({
      success: false,
      data: null,
      error: { code: "empty", message: "本文が空です" },
    });
  });

  it("生成の設定が無い再処理は履歴を変えず、設定後に再処理できる", async () => {
    const now = "2026-12-25T00:00:00.000Z";
    await insertQueuedImport(env.DB, {
      id: "failed-import",
      rawText: "本文",
      rawHash: "failed-import-hash",
      sourceLabel: null,
      now,
    });
    await updateImport(env.DB, "failed-import", {
      status: "failed",
      error: "前の失敗",
      now,
    });
    const created: unknown[] = [];
    const workflow = {
      async create(options: unknown) {
        created.push(options);
      },
      async get() {
        throw new Error("not found");
      },
    };
    const request = {
      origin: "https://stack.example.com",
      path: "/api/imports/failed-import/reprocess",
      body: "",
    };

    const missingKey = await call({
      ...request,
      env: { GENERATION_PROVIDER: "gemini", IMPORT_WORKFLOW: workflow },
    });
    expect(missingKey.status).toBe(500);
    expect(await missingKey.json()).toMatchObject({ error: { code: "config" } });
    expect(created).toEqual([]);
    const row = await env.DB.prepare(
      "SELECT status, error FROM imports WHERE id = 'failed-import'",
    ).first();
    expect(row).toEqual({ status: "failed", error: "前の失敗" });

    const withKey = await call({
      ...request,
      env: {
        GENERATION_PROVIDER: "gemini",
        GEMINI_API_KEY: "key",
        IMPORT_WORKFLOW: workflow,
      },
    });
    expect(withKey.status).toBe(202);
    expect(created).toHaveLength(1);
  });

  it("上限を超えた取り込みと再処理は 429 で、何も作らない", async () => {
    const created: unknown[] = [];
    const limited = {
      IMPORT_LIMIT: { limit: async () => ({ success: false }) },
      IMPORT_WORKFLOW: {
        async create(options: unknown) {
          created.push(options);
        },
      },
    };
    for (const path of ["/api/imports", "/api/imports/failed-import/reprocess"]) {
      const response = await call({
        origin: "https://stack.example.com",
        path,
        body: JSON.stringify({ text: "上限を超えた本文" }),
        env: limited,
      });
      expect(response.status).toBe(429);
      expect(await response.json()).toMatchObject({ error: { code: "rate_limited" } });
    }
    expect(created).toEqual([]);
    const row = await env.DB.prepare(
      "SELECT count(*) AS n FROM imports WHERE raw_text = '上限を超えた本文'",
    ).first();
    expect(row).toEqual({ n: 0 });
  });
});

async function call(input: {
  origin: string | null;
  body: string;
  path?: string;
  env?: Record<string, unknown>;
}): Promise<Response> {
  const token = await new SignJWT({ email: OWNER_EMAIL })
    .setProtectedHeader({ alg: "RS256", kid: "test" })
    .setIssuer(TEAM_DOMAIN)
    .setAudience(AUDIENCE)
    .setExpirationTime("2h")
    .sign(privateKey);
  const headers = new Headers({
    "cf-access-jwt-assertion": token,
    "content-type": "application/json",
  });
  if (input.origin !== null) {
    headers.set("origin", input.origin);
  }
  const ctx = createExecutionContext();
  const response = await worker.fetch(
    new IncomingRequest(`https://stack.example.com${input.path ?? "/api/imports"}`, {
      method: "POST",
      headers,
      body: input.body,
    }),
    { ...env, ...input.env } as Env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}
