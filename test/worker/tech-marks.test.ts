import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { mergeTech } from "../../src/worker/db/merge-tech";
import { loadOverview } from "../../src/worker/db/overview";
import { registerTechRoutes } from "../../src/worker/routes/techs";

const NOW = "2026-10-10T00:00:00.000Z";
const app = new Hono<{ Bindings: Env }>();
registerTechRoutes(app);

describe("スター、注目、お気に入り", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, created_at, updated_at)
         VALUES ('hono', 'Hono', 'hono', '${NOW}', '${NOW}'), ('honojs', 'Honojs', 'honojs', '${NOW}', '${NOW}')`,
      ),
    ]);
  });

  it("はじめは何も付いていない。送った印だけが変わり、状態は変わらない", async () => {
    expect(await marks("hono")).toEqual({ stars: 0, following: false, favorite: false, status: "unrated" });
    expect(await patch({ stars: 5, following: true })).toBe(200);
    expect(await patch({ favorite: true })).toBe(200);
    expect(await marks("hono")).toEqual({ stars: 5, following: true, favorite: true, status: "unrated" });
    expect(await patch({ stars: 0, following: false })).toBe(200);
    expect(await marks("hono")).toEqual({ stars: 0, following: false, favorite: true, status: "unrated" });
  });

  it("0 から 5 の整数でない数と、真偽でない印は拒む", async () => {
    for (const body of [{ stars: 6 }, { stars: -1 }, { stars: 2.5 }, { stars: "3" }, { following: 1 }, { favorite: null }]) {
      expect(await patch(body)).toBe(400);
    }
    expect(await marks("hono")).toEqual({ stars: 0, following: false, favorite: false, status: "unrated" });
  });

  it("印だけを変えても最終更新は変わらず、状態を変えると変わる", async () => {
    const updatedAt = () => env.DB.prepare("SELECT updated_at FROM techs WHERE id = 'hono'").first("updated_at");
    await patch({ stars: 3 });
    expect(await updatedAt()).toBe(NOW);
    await patch({ stars: 4, status: "adopted" });
    expect(await updatedAt()).not.toBe(NOW);
  });

  it("技術をまとめると、多い方のスターと、どちらかに付いていた印が残る", async () => {
    await patch({ stars: 2, following: true });
    await patch({ stars: 4, favorite: true }, "honojs");
    expect(await mergeTech(env.DB, { sourceId: "honojs", intoId: "hono", now: NOW })).toEqual({ ok: true });
    expect(await marks("hono")).toEqual({ stars: 4, following: true, favorite: true, status: "unrated" });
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

async function marks(id: string) {
  const overview = await loadOverview(env.DB, { status: null, tag: null, q: null });
  const tech = overview.flatMap((category) => category.ungrouped).find((item) => item.id === id);
  return tech && { stars: tech.stars, following: tech.following, favorite: tech.favorite, status: tech.status };
}
