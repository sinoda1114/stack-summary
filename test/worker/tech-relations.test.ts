import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { mergeTech } from "../../src/worker/db/merge-tech";
import { upsertTag } from "../../src/worker/db/tags";
import {
  insertTechRelation,
  loadRelationGraph,
} from "../../src/worker/db/tech-relations";
import { relationJudge } from "../../src/worker/ai/relation-judge";

const NOW = "2026-10-10T00:00:00.000Z";

describe("技術の関係とタグの名寄せ", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM tech_relations"),
      env.DB.prepare("DELETE FROM tech_aliases"),
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare("DELETE FROM tags"),
    ]);
  });

  it("自己参照と、同じ組の逆向きは書かない", async () => {
    const hono = await insertTech("Hono");
    const workers = await insertTech("Cloudflare Workers");
    expect(
      await insertTechRelation(env.DB, {
        fromTechId: hono,
        toTechId: hono,
        kind: "runs_on",
      }),
    ).toBe(false);
    expect(
      await insertTechRelation(env.DB, {
        fromTechId: hono,
        toTechId: workers,
        kind: "runs_on",
      }),
    ).toBe(true);
    expect(
      await insertTechRelation(env.DB, {
        fromTechId: workers,
        toTechId: hono,
        kind: "related",
      }),
    ).toBe(false);
    const graph = await loadRelationGraph(env.DB);
    expect(graph.edges).toEqual([
      { fromId: hono, toId: workers, kind: "runs_on" },
    ]);
    expect(graph.nodes.map((node) => node.name)).toEqual([
      "Cloudflare Workers",
      "Hono",
    ]);
    expect(relationJudge).toBeNull();
  });

  it("すべての技術を、状態、スター、分類、タグを付けて返す", async () => {
    const astro = await insertTech("Astro");
    const hono = await insertTech("Hono");
    await env.DB.batch([
      env.DB.prepare("UPDATE techs SET status = 'adopted', stars = 4, category_id = 'backend' WHERE id = ?").bind(hono),
      env.DB.prepare("INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES (?, 'backend.web')").bind(hono),
    ]);
    for (const [name, kind, techId] of [
      ["OSS", "topic", hono],
      ["oss", "vendor", hono],
      ["oss", "vendor", astro],
    ] as const) {
      await env.DB.prepare("INSERT INTO tech_tags (tech_id, tag_id, source) VALUES (?, ?, 'user')")
        .bind(techId, await upsertTag(env.DB, { name, kind }))
        .run();
    }
    const web = await env.DB.prepare("SELECT name FROM subcategories WHERE id = 'backend.web'").first<{ name: string }>();
    const graph = await loadRelationGraph(env.DB);
    expect(graph.nodes).toEqual([
      { id: astro, name: "Astro", status: "unrated", stars: 0, category: null, subcategories: [], tags: ["OSS"] },
      {
        id: hono,
        name: "Hono",
        status: "adopted",
        stars: 4,
        category: { id: "backend", name: "バックエンド・組み込む機能" },
        subcategories: [{ id: "backend.web", name: web?.name }],
        tags: ["OSS"],
      },
    ]);
  });

  it("同じメモの主題と比較を 1 組ずつつなぎ、保存した関係があればそちらを出す", async () => {
    const [hono, express, koa] = [await insertTech("Hono"), await insertTech("Express"), await insertTech("Koa")];
    await env.DB.batch([
      env.DB.prepare("INSERT INTO imports (id, raw_text, raw_hash, status, created_at, updated_at) VALUES ('i', 'x', 'x', 'done', ?, ?)").bind(NOW, NOW),
      ...["m1", "m2"].map((id) =>
        env.DB.prepare("INSERT INTO memos (id, import_id, title, body, created_at) VALUES (?, 'i', ?, ?, ?)").bind(id, id, id, NOW),
      ),
      ...(
        [
          ["m1", hono, "subject"],
          ["m1", express, "comparison"],
          ["m1", koa, "comparison"],
          ["m2", express, "subject"],
          ["m2", hono, "comparison"],
        ] as const
      ).map(([memoId, techId, relation]) =>
        env.DB.prepare("INSERT INTO memo_techs (memo_id, tech_id, relation) VALUES (?, ?, ?)").bind(memoId, techId, relation),
      ),
    ]);
    await insertTechRelation(env.DB, { fromTechId: koa, toTechId: hono, kind: "related" });
    const { edges } = await loadRelationGraph(env.DB);
    const [first, second] = [hono, express].sort();
    expect(edges).toEqual([
      { fromId: koa, toId: hono, kind: "related" },
      { fromId: first, toId: second, kind: "compared" },
    ]);
  });

  it("空白と大文字のタグは既存のタグに寄る", async () => {
    const first = await upsertTag(env.DB, { name: " Edge ", kind: "topic" });
    const second = await upsertTag(env.DB, { name: "edge", kind: "topic" });
    const vendor = await upsertTag(env.DB, { name: "Edge", kind: "vendor" });
    expect(second).toBe(first);
    expect(vendor).not.toBe(first);
    const names = await env.DB.prepare(
      "SELECT name, kind FROM tags ORDER BY kind, name",
    ).all<{ name: string; kind: string }>();
    expect(names.results).toEqual([
      { name: "Edge", kind: "topic" },
      { name: "Edge", kind: "vendor" },
    ]);
    await env.DB.prepare(
      "INSERT INTO tags (id, name, kind) VALUES ('tag-cf', 'Cloudflare', 'vendor')",
    ).run();
    expect(await upsertTag(env.DB, { name: "cloudflare", kind: "vendor" })).toBe("tag-cf");
    await env.DB.prepare(
      "INSERT INTO tags (id, name, kind, name_key) VALUES ('tag-spaced', 'Foo  Bar', 'topic', 'foo  bar'), ('tag-folded', 'foo bar', 'topic', 'foo bar')",
    ).run();
    expect(await upsertTag(env.DB, { name: "Foo  Bar", kind: "topic" })).toBe("tag-folded");
  });

  it("技術の統合は関係を残す側へ移し、自分自身と既存の組は捨てる", async () => {
    const hono = await insertTech("Hono");
    const next = await insertTech("Hono 本体");
    const workers = await insertTech("Cloudflare Workers");
    expect(
      await insertTechRelation(env.DB, {
        fromTechId: hono,
        toTechId: workers,
        kind: "runs_on",
      }),
    ).toBe(true);
    expect(
      await insertTechRelation(env.DB, {
        fromTechId: hono,
        toTechId: next,
        kind: "related",
      }),
    ).toBe(true);
    expect(
      await insertTechRelation(env.DB, {
        fromTechId: next,
        toTechId: workers,
        kind: "depends_on",
      }),
    ).toBe(true);
    expect(await mergeTech(env.DB, { sourceId: hono, intoId: next, now: NOW })).toEqual({
      ok: true,
    });
    const graph = await loadRelationGraph(env.DB);
    expect(graph.edges).toEqual([
      { fromId: next, toId: workers, kind: "depends_on" },
    ]);
  });
});

async function insertTech(name: string): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO techs (id, name, name_key, status, status_by, created_at, updated_at)
     VALUES (?, ?, ?, 'unrated', 'model', ?, ?)`,
  )
    .bind(id, name, name.toLowerCase(), NOW, NOW)
    .run();
  return id;
}
