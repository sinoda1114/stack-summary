import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { loadOverview } from "../../src/worker/db/overview";
import { registerTechRoutes } from "../../src/worker/routes/techs";

const NOW = "2026-10-10T00:00:00.000Z";
const app = new Hono<{ Bindings: Env }>();
registerTechRoutes(app);

describe("公式サイトの URL", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, reason, reason_by, created_at, updated_at)
         VALUES ('hono', 'Hono', 'hono', '速い', 'model', ?1, ?1)`,
      ).bind(NOW),
    ]);
  });

  it("付けて、消せる。ほかの項目には触れない", async () => {
    expect((await patch({ siteUrl: " https://hono.dev " })).body.data).toMatchObject({
      siteUrl: "https://hono.dev/",
      reason: "速い",
      reasonBy: "model",
    });
    expect((await patch({ status: "adopted" })).body.data).toMatchObject({ siteUrl: "https://hono.dev/" });
    expect((await patch({ siteUrl: "" })).body.data).toMatchObject({ siteUrl: null });
  });

  it("全体図にも出る", async () => {
    const listed = async () => (await loadOverview(env.DB, { status: null, tag: null, q: null })).at(-1)?.ungrouped;
    expect(await listed()).toMatchObject([{ id: "hono", siteUrl: null }]);
    await patch({ siteUrl: "https://hono.dev/" });
    expect(await listed()).toMatchObject([{ id: "hono", siteUrl: "https://hono.dev/" }]);
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "hono.dev", 1])("リンクにできない %s は断り、今の URL を残す", async (siteUrl) => {
    await patch({ siteUrl: "https://hono.dev/" });
    expect((await patch({ siteUrl })).status).toBe(400);
    expect(await env.DB.prepare("SELECT site_url FROM techs").first("site_url")).toBe("https://hono.dev/");
  });
});

async function patch(body: object) {
  const response = await app.request(
    "/api/techs/hono",
    { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    env,
  );
  return { status: response.status, body: await response.json<{ data: unknown }>() };
}
