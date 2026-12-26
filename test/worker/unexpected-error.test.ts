import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { app } from "../../src/worker/app";

const NOW = "2026-10-10T00:00:00.000Z";
const APP_ORIGIN = "https://stack.example.com";
const INTERNAL = {
  success: false,
  data: null,
  error: { code: "internal", message: "サーバーで問題が起きました。少し待ってからもう一度お試しください" },
};

describe("想定外の失敗", () => {
  let logged: MockInstance;

  beforeEach(async () => {
    logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare(
        "INSERT INTO techs (id, name, name_key, created_at, updated_at) VALUES ('hono', 'Hono', 'hono', ?1, ?1)",
      ).bind(NOW),
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("DB の失敗も共通の形で返し、中の文は記録にだけ残す", async () => {
    const response = await call("/api/overview", { DB: brokenDb(/./) });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(INTERNAL);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("技術の保存で DB が失敗したら、入力の誤りとは扱わない", async () => {
    const response = await patchTech({ stars: 3 }, { DB: brokenDb(/UPDATE techs/) });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(INTERNAL);
  });

  it("実在しない状態、大分類、小分類は 400 で理由を返す", async () => {
    for (const [body, message] of [
      [{ status: "missing" }, "状態が見つかりません"],
      [{ categoryId: "missing" }, "大分類が見つかりません"],
      [{ subcategoryIds: ["missing"] }, "小分類が見つかりません"],
    ] as const) {
      const response = await patchTech(body, {});
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "invalid", message } });
    }
  });
});

function patchTech(body: unknown, bindings: Partial<Env>) {
  return call("/api/techs/hono", bindings, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin: APP_ORIGIN },
    body: JSON.stringify(body),
  });
}

function call(path: string, bindings: Partial<Env>, init?: RequestInit) {
  const open = { PREVIEW_OPEN: "1", ACCESS_TEAM_DOMAIN: "", ACCESS_AUD: "" };
  return app.request(path, init, { ...env, ...open, ...bindings } as Env);
}

/** 当てはまる SQL だけを失敗させる DB。 */
function brokenDb(pattern: RegExp): D1Database {
  return new Proxy(env.DB, {
    get(db, key) {
      if (key === "prepare") {
        return (sql: string) => {
          if (pattern.test(sql)) {
            throw new Error("D1_ERROR: internal detail");
          }
          return db.prepare(sql);
        };
      }
      const value: unknown = Reflect.get(db, key);
      return typeof value === "function" ? value.bind(db) : value;
    },
  });
}
