import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { mergeTech } from "../../src/worker/db/merge-tech";
import { loadOverview } from "../../src/worker/db/overview";
import { registerTechRoutes } from "../../src/worker/routes/techs";

const NOW = "2026-10-10T00:00:00.000Z";
const app = new Hono<{ Bindings: Env }>();
registerTechRoutes(app);

describe("スター", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, created_at, updated_at)
         VALUES ('hono', 'Hono', 'hono', '${NOW}', '${NOW}'), ('honojs', 'Honojs', 'honojs', '${NOW}', '${NOW}')`,
      ),
    ]);
  });

  it("はじめは 0。変えても、状態は変わらない", async () => {
    expect(await starsAndStatus("hono")).toEqual({ stars: 0, status: "unrated" });
    expect(await patch({ stars: 5 })).toBe(200);
    expect(await starsAndStatus("hono")).toEqual({ stars: 5, status: "unrated" });
    expect(await patch({ stars: 0 })).toBe(200);
    expect(await starsAndStatus("hono")).toEqual({ stars: 0, status: "unrated" });
  });

  it("0 から 5 の整数でない数は拒む", async () => {
    for (const stars of [6, -1, 2.5, "3", null]) {
      expect(await patch({ stars })).toBe(400);
    }
    expect(await starsAndStatus("hono")).toEqual({ stars: 0, status: "unrated" });
  });

  it("スターだけを変えても最終更新は変わらず、状態を変えると変わる", async () => {
    const updatedAt = () => env.DB.prepare("SELECT updated_at FROM techs WHERE id = 'hono'").first("updated_at");
    await patch({ stars: 3 });
    expect(await updatedAt()).toBe(NOW);
    await patch({ stars: 4, status: "adopted" });
    expect(await updatedAt()).not.toBe(NOW);
  });

  it("技術をまとめると、多い方のスターが残る", async () => {
    await patch({ stars: 2 });
    await patch({ stars: 4 }, "honojs");
    expect(await mergeTech(env.DB, { sourceId: "honojs", intoId: "hono", now: NOW })).toEqual({ ok: true });
    expect(await starsAndStatus("hono")).toEqual({ stars: 4, status: "unrated" });
  });
});

async function patch(body: unknown, id = "hono"): Promise<number> {
  const response = await app.request(
    `/api/techs/${id}`,
    { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    env,
  );
  return response.status;
}

async function starsAndStatus(id: string) {
  const overview = await loadOverview(env.DB, { status: null, tag: null, q: null });
  const tech = overview.flatMap((category) => category.ungrouped).find((item) => item.id === id);
  return tech && { stars: tech.stars, status: tech.status };
}
