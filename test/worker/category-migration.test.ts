import { applyD1Migrations, env } from "cloudflare:test";
import type { D1Migration } from "@cloudflare/vitest-plugin";
import { describe, expect, it } from "vitest";
import { loadOverview } from "../../src/worker/db/overview";

const NOW = "2026-10-10T00:00:00.000Z";
const { UPGRADE_DB: db, TEST_MIGRATIONS: migrations } = env as Env & {
  UPGRADE_DB: D1Database;
  TEST_MIGRATIONS: D1Migration[];
};

describe("15 個の大分類への移行", () => {
  it("既存の技術と小分類を残したまま、名前と並びを変える", async () => {
    await applyD1Migrations(db, migrations.filter((item) => item.name < "0003"));
    await db.batch([
      subcategory("frontend.ui", "frontend", "UIライブラリ"),
      subcategory("backend.web", "backend", "Webフレームワーク"),
      subcategory("database.relational", "database", "リレーショナルデータベース"),
      subcategory("devtools.build", "dev-tools", "ビルドツール"),
      subcategory("mine", "infra", "ホスティング"),
      tech("react", "frontend", "user"),
      tech("sqlite", "database", "model"),
      tech("loose", null, null),
      link("react", "frontend.ui"),
      link("sqlite", "database.relational"),
    ]);
    const before = await rows();

    await applyD1Migrations(db, migrations);

    // 後の migration が足した列は見ない。もとの列の値が変わらないことを確かめる。
    expect(await rows()).toMatchObject(before);
    const overview = await loadOverview(db, { status: null, tag: null, q: null });
    expect(overview.filter((category) => category.id !== null)).toHaveLength(15);
    const placed = overview.flatMap((category) =>
      category.subcategories.flatMap((item) =>
        item.techs.map((found) => `${category.name} / ${item.name} / ${found.name}`),
      ),
    );
    expect(placed).toEqual(["フロントエンド / UI 部品集 / react", "データベース・データ / リレーショナル DB / sqlite"]);
    const infra = overview.find((category) => category.id === "infra");
    expect(infra?.subcategories.filter((item) => item.name === "ホスティング")).toMatchObject([{ id: "mine" }]);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM subcategories").first<{ n: number }>();
    expect(count?.n).toBe(152);
  });

  it("本番に先に入れた見直しと 0004 が重なっても、小分類と利用者が変えた名前は変わらない", async () => {
    const review = migrations.find((item) => item.name.startsWith("0004"));
    await env.DB.prepare("UPDATE subcategories SET name = 'Git の置き場' WHERE id = 'dev-tools.git-host'").run();
    const before = await env.DB.prepare("SELECT * FROM subcategories ORDER BY id").all();

    await env.DB.batch((review?.queries ?? []).map((query) => env.DB.prepare(query)));

    expect(review?.queries.length).toBeGreaterThan(0);
    const after = await env.DB.prepare("SELECT * FROM subcategories ORDER BY id").all();
    expect(after.results).toEqual(before.results);
  });
});

async function rows() {
  const techs = await db.prepare("SELECT * FROM techs ORDER BY id").all();
  const links = await db.prepare("SELECT tech_id, subcategory_id FROM tech_subcategories ORDER BY tech_id").all();
  return { techs: techs.results, links: links.results };
}

function subcategory(id: string, categoryId: string, name: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
       VALUES (?, ?, ?, 1, 'user', 1, ?)`,
    )
    .bind(id, categoryId, name, NOW);
}

function tech(name: string, categoryId: string | null, classifiedBy: string | null): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO techs (id, name, name_key, category_id, classified_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(name, name, name, categoryId, classifiedBy, NOW, NOW);
}

function link(techId: string, subcategoryId: string): D1PreparedStatement {
  return db
    .prepare("INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES (?, ?)")
    .bind(techId, subcategoryId);
}
