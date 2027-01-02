import { applyD1Migrations, env } from "cloudflare:test";
import type { D1Migration } from "@cloudflare/vitest-plugin";
import { describe, expect, it } from "vitest";

const AT = "2027-01-02T00:00:00.000Z";
const { UPGRADE_DB: db, TEST_MIGRATIONS: migrations } = env as Env & {
  UPGRADE_DB: D1Database;
  TEST_MIGRATIONS: D1Migration[];
};

describe("0015 の分類の作り直し", () => {
  it("技術を残したまま大分類を移し、利用者が変えたものと、技術の残る古い小分類に触れない", async () => {
    await applyD1Migrations(db, migrations.filter((item) => item.name < "0015"));
    await db.batch([
      db.prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at) VALUES
           ('mine.b', 'frontend', '自分の置き場 B', 90, 'user', 1, ?1), ('mine.a', 'frontend', '自分の置き場 A', 91, 'user', 1, ?1),
           ('mine.bot', 'security', 'ボット対策', 92, 'user', 1, ?1), ('mine.pay', 'backend', '決済', 93, 'user', 1, ?1),
           ('mine.mail', 'external-api', 'メール送信', 94, 'user', 1, ?1)`,
      ).bind(AT),
      db.prepare("INSERT INTO categories (id, name, sort_order, created_at) VALUES ('mine', '自分の大分類', 16, ?1)").bind(AT),
      db.prepare("UPDATE subcategories SET name = '電子メール' WHERE id = 'external-api.mail'"),
      db.prepare("UPDATE subcategories SET category_id = 'reference' WHERE id = 'app.video'"),
      db.prepare("UPDATE subcategories SET name = '自作' WHERE id = 'app.own'"),
      db.prepare("UPDATE categories SET name = '手元のアプリ' WHERE id = 'app'"),
      db.prepare(
        `INSERT INTO techs (id, name, name_key, category_id, classified_by, stars, created_at, updated_at) VALUES
           ('mantine', 'Mantine', 'mantine', 'frontend', 'user', 5, ?1, ?1),
           ('both', 'Both', 'both', 'frontend', 'user', 0, ?1, ?1),
           ('resend', 'Resend', 'resend', 'external-api', 'user', 0, ?1, ?1),
           ('exa', 'Exa', 'exa', 'external-api', 'user', 0, ?1, ?1),
           ('loose', 'Loose', 'loose', NULL, NULL, 0, ?1, ?1)`,
      ).bind(AT),
      db.prepare(
        `INSERT INTO tech_subcategories (tech_id, subcategory_id, sort_order) VALUES
           ('mantine', 'frontend.ui', 3), ('both', 'frontend.ui', NULL), ('both', 'frontend.state', NULL),
           ('resend', 'external-api.mail', NULL), ('exa', 'external-api.directory', NULL)`,
      ),
    ]);
    const placedBefore = await all("SELECT * FROM tech_subcategories ORDER BY tech_id, subcategory_id");

    await applyD1Migrations(db, migrations);

    expect(await all("SELECT * FROM tech_subcategories ORDER BY tech_id, subcategory_id")).toEqual(placedBefore);
    expect(await all("SELECT id, category_id, stars FROM techs ORDER BY id")).toEqual([
      { id: "both", category_id: "frontend", stars: 0 },
      { id: "exa", category_id: "external-api", stars: 0 },
      { id: "loose", category_id: null, stars: 0 },
      { id: "mantine", category_id: "ui", stars: 5 },
      { id: "resend", category_id: "backend", stars: 0 },
    ]);
    expect(
      await all(
        `SELECT id, category_id, name FROM subcategories
         WHERE id IN ('app.own', 'app.social', 'app.video', 'external-api.directory', 'external-api.mail', 'external-api.map', 'external-api.payment', 'security.bot')
         ORDER BY id`,
      ),
    ).toEqual([
      { id: "app.own", category_id: "app", name: "自作" },
      { id: "app.video", category_id: "reference", name: "コードで動画を作る" },
      { id: "external-api.directory", category_id: "external-api", name: "AI 向けの Web 検索・サービス検索" },
      { id: "external-api.mail", category_id: "backend", name: "電子メール" },
      { id: "external-api.map", category_id: "backend", name: "地図・交通のデータ" },
      { id: "external-api.payment", category_id: "backend", name: "決済・課金" },
    ]);
    expect(await all("SELECT id, name FROM categories WHERE sort_order > 14 ORDER BY sort_order")).toEqual([
      { id: "app", name: "手元のアプリ" },
      { id: "reference", name: "資料" },
      { id: "external-api", name: "外部サービス・API" },
      { id: "mine", name: "自分の大分類" },
    ]);
    expect(await all("SELECT id FROM subcategories WHERE category_id = 'frontend' AND sort_order > 100 ORDER BY sort_order")).toEqual([
      { id: "mine.b" },
      { id: "mine.a" },
    ]);
    expect(await all("SELECT category_id FROM subcategories GROUP BY category_id, sort_order HAVING COUNT(*) > 1")).toEqual([]);

    const once = await state();
    const rebuild = migrations.find((item) => item.name.startsWith("0015"));
    expect(rebuild?.queries.length).toBeGreaterThan(0);
    await db.batch((rebuild?.queries ?? []).map((query) => db.prepare(query)));
    expect(await state()).toEqual(once);
  });
});

async function all(sql: string): Promise<Record<string, unknown>[]> {
  return (await db.prepare(sql).all()).results;
}

async function state() {
  return {
    categories: await all("SELECT * FROM categories ORDER BY id"),
    subcategories: await all("SELECT * FROM subcategories ORDER BY id"),
    techs: await all("SELECT * FROM techs ORDER BY id"),
  };
}
