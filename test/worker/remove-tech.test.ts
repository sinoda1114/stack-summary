import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { promoteMention } from "../../src/worker/db/promote-mention";
import { resolveExtractedTech } from "../../src/worker/ingest/resolve-tech";
import { registerTechRoutes } from "../../src/worker/routes/techs";

const NOW = "2026-10-10T00:00:00.000Z";
const TABLES = [
  "techs",
  "tech_aliases",
  "memo_techs",
  "memo_mentions",
  "tech_tags",
  "tech_subcategories",
  "tech_relations",
  "skipped_tech_names",
];
const app = new Hono<{ Bindings: Env }>();
registerTechRoutes(app);

describe("技術を消す", () => {
  beforeEach(async () => {
    await env.DB.batch(
      [
        "DELETE FROM techs",
        "DELETE FROM memos",
        "DELETE FROM imports",
        "DELETE FROM tags",
        "DELETE FROM skipped_tech_names",
        `INSERT INTO imports (id, raw_text, raw_hash, status, created_at, updated_at) VALUES ('import', 'x', 'x', 'done', '${NOW}', '${NOW}')`,
        `INSERT INTO memos (id, import_id, title, body, created_at) VALUES ('one', 'import', '1', '1', '${NOW}'), ('two', 'import', '2', '2', '${NOW}')`,
        `INSERT INTO techs (id, name, name_key, category_id, status, status_by, reason, reason_by, site_url, classified_by, prompt_version, stars, created_at, updated_at)
         VALUES ('ses', 'Amazon SES', 'amazonses', 'external-api', 'watching', 'user', '安い', 'user', 'https://aws.amazon.com/ses/', 'user', 'v1', 4, '${NOW}', '${NOW}'),
                ('resend', 'Resend', 'resend', 'external-api', 'unrated', 'model', NULL, NULL, NULL, 'model', NULL, 0, '${NOW}', '${NOW}')`,
        `INSERT INTO tech_aliases (alias_key, alias, tech_id, source) VALUES ('amazonses', 'Amazon SES', 'ses', 'model'), ('ses', 'SES', 'ses', 'user')`,
        `INSERT INTO memo_techs (memo_id, tech_id, relation) VALUES ('one', 'ses', 'subject'), ('two', 'ses', 'comparison'), ('two', 'resend', 'subject')`,
        `INSERT INTO memo_mentions (memo_id, name) VALUES ('two', 'Amazon SES')`,
        `INSERT INTO tags (id, name, kind, name_key) VALUES ('aws', 'AWS', 'vendor', 'aws')`,
        `INSERT INTO tech_tags (tech_id, tag_id, source) VALUES ('ses', 'aws', 'user')`,
        `INSERT INTO tech_subcategories (tech_id, subcategory_id, sort_order)
         SELECT 'ses', id, 3 FROM subcategories WHERE category_id = 'external-api' ORDER BY id LIMIT 2`,
        `INSERT INTO tech_relations (from_tech_id, to_tech_id, kind) VALUES ('resend', 'ses', 'runs_on')`,
      ].map((sql) => env.DB.prepare(sql)),
    );
  });

  it("メモを残して名前を言及にし、取り消すとすべての行が元どおりになる", async () => {
    const before = await snapshot();
    const { status, undo } = await call("DELETE", "/api/techs/ses");
    expect(status).toBe(200);
    const after = await snapshot();
    expect(after.techs?.map((row) => row.id)).toEqual(["resend"]);
    expect(after.tech_aliases).toEqual([]);
    expect(after.tech_relations).toEqual([]);
    expect(after.memo_mentions).toEqual([
      { memo_id: "one", name: "Amazon SES" },
      { memo_id: "two", name: "Amazon SES" },
    ]);
    expect(after.skipped_tech_names?.map((row) => row.name_key)).toEqual(["amazonses", "ses"]);
    const memos = await env.DB.prepare("SELECT COUNT(*) AS count FROM memos").first();
    expect(memos).toEqual({ count: 2 });

    expect((await call("POST", "/api/techs/restore", undo)).status).toBe(200);
    expect(await snapshot()).toEqual(before);
  });

  it("消した名前は、取り込みで主題や比較に出ても言及に留め、メモから登録し直すとその名前はまた技術になる", async () => {
    await call("DELETE", "/api/techs/ses");
    const resolved = await resolveExtractedTech(env.DB, {
      memoId: "one",
      name: "SES",
      aliases: ["Simple Email Service"],
      relation: "comparison",
      now: NOW,
      // 近い技術が選ばれていても、消した名前はその技術の別名にしない。
      nearTechId: "resend",
    });
    expect(resolved).toEqual({ kind: "mention", name: "SES", discarded: [] });
    const kept = await snapshot();
    expect(kept.techs?.map((row) => row.id)).toEqual(["resend"]);
    expect(kept.tech_aliases).toEqual([]);

    // 別名が当たるだけの別の名前は、新しい技術として作る。
    const other = await resolveExtractedTech(env.DB, {
      memoId: "one",
      name: "Amazon Simple Email Service v2",
      aliases: ["SES"],
      relation: "subject",
      now: NOW,
    });
    expect(other.kind).toBe("attached");

    const promoted = await promoteMention(env.DB, { memoId: "one", name: "Amazon SES", now: NOW });
    expect(promoted.ok).toBe(true);
    const again = await resolveExtractedTech(env.DB, {
      memoId: "two",
      name: "Amazon SES",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    expect(again.kind).toBe("attached");
    expect((await snapshot()).skipped_tech_names?.map((row) => row.name_key)).toEqual(["ses"]);
  });

  it("取り消しは、別の技術を消したときに控えた名前を残す", async () => {
    await env.DB.prepare(
      `INSERT INTO skipped_tech_names (name_key, name, created_at) VALUES ('ses', 'SES', '${NOW}')`,
    ).run();
    const { undo } = await call("DELETE", "/api/techs/ses");
    expect((await call("POST", "/api/techs/restore", undo)).status).toBe(200);
    expect((await snapshot()).skipped_tech_names?.map((row) => row.name_key)).toEqual(["ses"]);
  });

  it("公式サイトの列が無かった版の取り消しデータでも戻せる", async () => {
    const { undo } = await call("DELETE", "/api/techs/ses");
    const { site_url: _, ...tech } = (undo as { tech: Record<string, unknown> }).tech;
    expect((await call("POST", "/api/techs/restore", { ...(undo as object), tech })).status).toBe(200);
    expect(await env.DB.prepare("SELECT site_url FROM techs WHERE id = 'ses'").first("site_url")).toBeNull();
  });

  it("戻す前に消えた相手やメモとの紐づけは飛ばす", async () => {
    const { undo } = await call("DELETE", "/api/techs/ses");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM techs WHERE id = 'resend'"),
      env.DB.prepare("DELETE FROM memos WHERE id = 'one'"),
      env.DB.prepare("DELETE FROM tags"),
    ]);
    expect((await call("POST", "/api/techs/restore", undo)).status).toBe(200);
    const after = await snapshot();
    expect(after.memo_techs?.map((row) => row.memo_id)).toEqual(["two"]);
    expect(after.tech_relations).toEqual([]);
    expect(after.tech_tags).toEqual([]);
  });

  it("同じ名前の技術がまたできていたら、戻さずに知らせる", async () => {
    const { undo } = await call("DELETE", "/api/techs/ses");
    const promoted = await promoteMention(env.DB, { memoId: "one", name: "Amazon SES", now: NOW });
    expect(promoted.ok).toBe(true);
    const before = await snapshot();
    expect((await call("POST", "/api/techs/restore", undo)).status).toBe(409);
    expect(await snapshot()).toEqual(before);
  });

  it("無い技術と壊れた取り消しの内容は拒む", async () => {
    expect((await call("DELETE", "/api/techs/none")).status).toBe(404);
    expect((await call("POST", "/api/techs/restore", { tech: { id: "ses" } })).status).toBe(400);
  });
});

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; undo: unknown }> {
  const response = await app.request(
    path,
    { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) },
    env,
  );
  const { data } = await response.json<{ data: { undo?: unknown } | null }>();
  return { status: response.status, undo: data?.undo };
}

async function snapshot(): Promise<Record<string, Record<string, unknown>[]>> {
  const results = await env.DB.batch<Record<string, unknown>>(
    TABLES.map((table) => env.DB.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`)),
  );
  return Object.fromEntries(TABLES.map((table, index) => [table, results[index]?.results ?? []]));
}
