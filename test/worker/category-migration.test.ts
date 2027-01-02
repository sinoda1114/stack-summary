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

    await applyD1Migrations(db, migrations.filter((item) => item.name < "0015"));

    // 後の migration が足した列は見ない。もとの列の値が変わらないことを確かめる。
    expect(await rows()).toMatchObject(before);
    const overview = await loadOverview(db, { status: null, tag: null, q: null });
    expect(overview.filter((category) => category.id !== null)).toHaveLength(15);
    const placed = overview.flatMap((category) =>
      category.subcategories.flatMap((item) =>
        item.techs.map((found) => `${category.name} / ${item.name} / ${found.name}`),
      ),
    );
    expect(placed).toEqual(["フロントエンド / UI 部品集 / react", "データベース・データ / SQLite 系 / sqlite"]);
    const infra = overview.find((category) => category.id === "infra");
    expect(infra?.subcategories.filter((item) => item.name === "ホスティング")).toMatchObject([{ id: "mine" }]);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM subcategories").first<{ n: number }>();
    expect(count?.n).toBe(151);
  });

  it("本番に先に入れた見直しと 0004 が重なっても、小分類と利用者が変えた名前は変わらない", async () => {
    const review = migrations.find((item) => item.name.startsWith("0004"));
    await env.DB.prepare("UPDATE subcategories SET name = 'Git の置き場' WHERE id = 'dev-tools.git-host'").run();
    // 並びは比べない。0004 は当時の並びの値を条件にしていて、0014 が小分類を足して後ろへ送った行に当たる(本番で 0004 を流し直すことはない)。
    const before = await env.DB.prepare("SELECT id, category_id, name, created_by, reviewed FROM subcategories ORDER BY id").all();

    await env.DB.batch((review?.queries ?? []).map((query) => env.DB.prepare(query)));

    expect(review?.queries.length).toBeGreaterThan(0);
    const after = await env.DB.prepare("SELECT id, category_id, name, created_by, reviewed FROM subcategories ORDER BY id").all();
    expect(after.results).toEqual(before.results);
  });

  it("0006 は、技術を残して小分類をまとめ、利用者が変えた名前、足した小分類、移した小分類を残す", async () => {
    const review = migrations.find((item) => item.name.startsWith("0006"));
    const at = "2026-12-25T00:00:00.000Z";
    await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
         VALUES ('language.markup', 'frontend', '画面の書き方の記法', 3, 'user', 1, ?1)`,
      ).bind(at),
      env.DB.prepare("DELETE FROM subcategories WHERE id = 'language.lang'"),
      env.DB.prepare("UPDATE subcategories SET name = 'サーバーの枠組み' WHERE id = 'backend.web'"),
      env.DB.prepare("UPDATE subcategories SET name = '監視・エラー追跡' WHERE id = 'devops.monitoring'"),
      env.DB.prepare("UPDATE subcategories SET category_id = 'language' WHERE id = 'language.markup'"),
      env.DB.prepare("UPDATE subcategories SET category_id = 'frontend', sort_order = 22 WHERE id = 'language.schema'"),
      env.DB.prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at) VALUES
           ('devops.log', 'infra', 'ログ', 9, 'user', 1, ?1), ('mine.edge', 'infra', 'エッジ', 8, 'user', 1, ?1)`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, status, status_by, category_id, classified_by, created_at, updated_at) VALUES
           ('evlog', 'evlog', 'evlog', 'unrated', 'model', 'infra', 'user', ?1, ?1),
           ('jsx', 'JSX', 'jsx', 'unrated', 'model', 'language', 'user', ?1, ?1),
           ('mdx', 'MDX', 'mdx', 'unrated', 'model', 'language', 'user', ?1, ?1),
           ('stray', 'stray', 'stray', 'unrated', 'model', 'backend', 'user', ?1, ?1)`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES
           ('evlog', 'devops.log'), ('jsx', 'language.markup'), ('mdx', 'language.markup'),
           ('mdx', 'language.runtime'), ('stray', 'frontend.ui')`,
      ),
    ]);

    await env.DB.batch((review?.queries ?? []).map((query) => env.DB.prepare(query)));

    const placed = await env.DB.prepare(
      `SELECT t.id, t.category_id, group_concat(ts.subcategory_id) AS subcategories
       FROM techs t JOIN tech_subcategories ts ON ts.tech_id = t.id
       WHERE t.id IN ('evlog', 'jsx', 'mdx', 'stray') GROUP BY t.id ORDER BY t.id`,
    ).all();
    expect(placed.results).toEqual([
      { id: "evlog", category_id: "devops", subcategories: "devops.monitoring" },
      { id: "jsx", category_id: "frontend", subcategories: "language.markup" },
      { id: "mdx", category_id: "language", subcategories: expect.stringContaining("language.runtime") },
      { id: "stray", category_id: "backend", subcategories: "frontend.ui" },
    ]);
    const changed = await env.DB.prepare(
      `SELECT id, category_id, name, sort_order FROM subcategories
       WHERE id IN ('backend.web', 'devops.log', 'devops.monitoring', 'language.lang', 'language.schema', 'mine.edge', 'infra.tunnel')
       ORDER BY id`,
    ).all();
    expect(changed.results).toEqual([
      { id: "backend.web", category_id: "backend", name: "サーバーの枠組み", sort_order: 1 },
      { id: "devops.monitoring", category_id: "devops", name: "監視・ログ・エラー追跡", sort_order: 6 },
      { id: "infra.tunnel", category_id: "infra", name: "トンネル", sort_order: 8 },
      { id: "language.lang", category_id: "language", name: "プログラミング言語", sort_order: 1 },
      { id: "language.schema", category_id: "frontend", name: "スキーマ・入力値の検証", sort_order: 122 },
      { id: "mine.edge", category_id: "infra", name: "エッジ", sort_order: 108 },
    ]);
  });

  it("0013 は、CMS の技術をサイト制作にまとめ、技術の入った NoSQL と利用者が変えた名前を残す", async () => {
    const review = migrations.find((item) => item.name.startsWith("0013"));
    const at = "2026-12-26T00:00:00.000Z";
    await env.DB.batch([
      externalApi(at),
      env.DB.prepare("UPDATE subcategories SET category_id = 'external-api' WHERE id = 'external-api.mail'"),
      env.DB.prepare("UPDATE subcategories SET name = 'サイト制作' WHERE id = 'app-build.site'"),
      env.DB.prepare("UPDATE subcategories SET name = '置くだけの公開' WHERE id = 'infra.drop'"),
      env.DB.prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at) VALUES
           ('external-api.cms', 'external-api', 'CMS', 3, 'user', 1, ?1), ('database.nosql', 'database', 'NoSQL', 3, 'user', 1, ?1)`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, status, status_by, category_id, classified_by, created_at, updated_at) VALUES
           ('emdash', 'EmDash', 'emdash', 'unrated', 'model', 'external-api', 'user', ?1, ?1),
           ('mailcms', 'MailCMS', 'mailcms', 'unrated', 'model', 'external-api', 'user', ?1, ?1),
           ('docdb', 'DocDB', 'docdb', 'unrated', 'model', 'database', 'user', ?1, ?1)`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES
           ('emdash', 'external-api.cms'), ('mailcms', 'external-api.cms'), ('mailcms', 'external-api.mail'),
           ('docdb', 'database.nosql')`,
      ),
    ]);
    const queries = (review?.queries ?? []).map((query) => env.DB.prepare(query));
    expect(queries.length).toBeGreaterThan(0);

    await env.DB.batch(queries);
    await env.DB.batch((review?.queries ?? []).map((query) => env.DB.prepare(query)));
    const placed = await env.DB.prepare(
      `SELECT t.id, t.category_id, group_concat(ts.subcategory_id) AS subcategories
       FROM techs t JOIN tech_subcategories ts ON ts.tech_id = t.id
       WHERE t.id IN ('emdash', 'mailcms', 'docdb') GROUP BY t.id ORDER BY t.id`,
    ).all<{ id: string; category_id: string; subcategories: string }>();
    expect(placed.results.map((row) => ({ ...row, subcategories: row.subcategories.split(",").sort().join(",") }))).toEqual([
      { id: "docdb", category_id: "database", subcategories: "database.nosql" },
      { id: "emdash", category_id: "app-build", subcategories: "app-build.site" },
      { id: "mailcms", category_id: "external-api", subcategories: "app-build.site,external-api.mail" },
    ]);
    const named = await env.DB.prepare(
      `SELECT id, name FROM subcategories
       WHERE id IN ('app-build.site', 'database.distributed', 'database.nosql', 'database.relational', 'external-api.cms', 'infra.drop', 'infra.selfhost')
       ORDER BY id`,
    ).all();
    expect(named.results).toEqual([
      { id: "app-build.site", name: "サイト制作・CMS" },
      { id: "database.distributed", name: "分散 SQL(NewSQL)" },
      { id: "database.nosql", name: "NoSQL" },
      { id: "database.relational", name: "SQLite 系" },
      { id: "infra.drop", name: "置くだけの公開" },
      { id: "infra.selfhost", name: "セルフホスト用の PaaS" },
    ]);
  });

  it("0013 は、利用者が名前を変えた CMS と NoSQL には触れない", async () => {
    const review = migrations.find((item) => item.name.startsWith("0013"));
    const at = "2026-12-26T00:00:00.000Z";
    await env.DB.batch([
      externalApi(at),
      env.DB.prepare("DELETE FROM tech_subcategories WHERE subcategory_id = 'database.nosql'"),
      env.DB.prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at) VALUES
           ('external-api.cms', 'external-api', 'ヘッドレス CMS', 3, 'user', 1, ?1), ('database.nosql', 'database', 'ドキュメント DB', 3, 'user', 1, ?1)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, status, status_by, category_id, classified_by, created_at, updated_at)
         VALUES ('sanity', 'Sanity', 'sanity', 'unrated', 'model', 'external-api', 'user', ?1, ?1)`,
      ).bind(at),
      env.DB.prepare("INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES ('sanity', 'external-api.cms')"),
    ]);
    const queries = (review?.queries ?? []).map((query) => env.DB.prepare(query));
    expect(queries.length).toBeGreaterThan(0);

    await env.DB.batch(queries);

    const kept = await env.DB.prepare(
      "SELECT id, name FROM subcategories WHERE id IN ('external-api.cms', 'database.nosql') ORDER BY id",
    ).all();
    expect(kept.results).toEqual([
      { id: "database.nosql", name: "ドキュメント DB" },
      { id: "external-api.cms", name: "ヘッドレス CMS" },
    ]);
    const placed = await env.DB.prepare(
      `SELECT t.category_id, ts.subcategory_id FROM techs t JOIN tech_subcategories ts ON ts.tech_id = t.id WHERE t.id = 'sanity'`,
    ).all();
    expect(placed.results).toEqual([{ category_id: "external-api", subcategory_id: "external-api.cms" }]);
  });
  it("0014 は、小分類を分け、記法を画面の設計・書き方へまとめ、技術の入った置き場と利用者が変えた名前を残す", async () => {
    const review = migrations.find((item) => item.name.startsWith("0014"));
    const at = "2027-01-02T00:00:00.000Z";
    await env.DB.batch([
      env.DB.prepare(
        "DELETE FROM subcategories WHERE id IN ('app.design', 'app.asset', 'app.design-ref', 'ai-dev-tools.cloud-fleet', 'ai-dev-tools.teamwork', 'ai-dev-tools.factory', 'ai-app.framework')",
      ),
      env.DB.prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at) VALUES
           ('app.design', 'app', '画像・デザイン', 0, 'user', 1, ?1),
           ('ai-dev-tools.orchestrate', 'ai-dev-tools', '複数エージェントの管理', 6, 'user', 1, ?1),
           ('ai-app.kit', 'ai-app', 'エージェント開発キット', 1, 'user', 1, ?1),
           ('ai-app.tool', 'ai-app', '道具箱', 2, 'user', 1, ?1),
           ('ai-model.benchmark', 'ai-model', '性能の比較', 11, 'user', 1, ?1),
           ('language.markup', 'frontend', '画面の書き方の記法', 3, 'user', 1, ?1),
           ('backend.auth-spec', 'backend', '認証の規格', 7, 'user', 1, ?1),
           ('security.standard', 'security', '監査・規制の基準', 9, 'user', 1, ?1),
           ('reference.term', 'reference', '言葉の意味', 1, 'user', 1, ?1),
           ('factory-by-user', 'ai-dev-tools', 'Software Factory', 15, 'user', 1, ?1)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, status, status_by, category_id, classified_by, created_at, updated_at) VALUES
           ('tsrx', 'TSRX', 'tsrx', 'unrated', 'model', 'frontend', 'user', ?1, ?1),
           ('oidc', 'OIDC', 'oidc', 'unrated', 'model', 'backend', 'user', ?1, ?1)`,
      ).bind(at),
      env.DB.prepare(
        "INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES ('tsrx', 'language.markup'), ('oidc', 'backend.auth-spec')",
      ),
    ]);
    const queries = review?.queries ?? [];
    expect(queries.length).toBeGreaterThan(0);

    await env.DB.batch(queries.map((query) => env.DB.prepare(query)));
    const once = await env.DB.prepare("SELECT * FROM subcategories ORDER BY id").all();
    await env.DB.batch(queries.map((query) => env.DB.prepare(query)));

    expect((await env.DB.prepare("SELECT * FROM subcategories ORDER BY id").all()).results).toEqual(once.results);
    const named = await env.DB.prepare(
      `SELECT id, name FROM subcategories
       WHERE id IN ('app.design', 'app.design-ref', 'app.asset', 'ai-dev-tools.orchestrate', 'ai-dev-tools.cloud-fleet',
                    'ai-dev-tools.teamwork', 'ai-dev-tools.factory', 'factory-by-user', 'ai-app.kit', 'ai-app.framework',
                    'ai-app.tool', 'ai-model.benchmark', 'backend.auth-spec', 'reference.term')
       ORDER BY id`,
    ).all();
    expect(named.results).toEqual([
      { id: "ai-app.framework", name: "エージェントのフレームワーク" },
      { id: "ai-app.kit", name: "AI の SDK・ライブラリ" },
      { id: "ai-app.tool", name: "道具箱" },
      { id: "ai-dev-tools.cloud-fleet", name: "クラウドで任せるエージェント群" },
      { id: "ai-dev-tools.orchestrate", name: "並列エージェントの作業環境" },
      { id: "ai-dev-tools.teamwork", name: "人とエージェントの共同作業" },
      { id: "ai-model.benchmark", name: "AI ベンチマーク" },
      { id: "app.asset", name: "画像・素材づくり" },
      { id: "app.design", name: "UI デザインツール" },
      { id: "app.design-ref", name: "デザインの実例集" },
      { id: "backend.auth-spec", name: "認証の規格" },
      { id: "factory-by-user", name: "Software Factory" },
      { id: "reference.term", name: "言葉の意味" },
    ]);
    const placed = await env.DB.prepare(
      "SELECT tech_id, subcategory_id FROM tech_subcategories WHERE tech_id IN ('tsrx', 'oidc') ORDER BY tech_id",
    ).all();
    expect(placed.results).toEqual([
      { tech_id: "oidc", subcategory_id: "backend.auth-spec" },
      { tech_id: "tsrx", subcategory_id: "frontend.pattern" },
    ]);
    const gone = await env.DB.prepare(
      `SELECT id FROM subcategories
       WHERE id IN ('language.markup', 'security.standard', 'ai-model.context', 'reference.principle', 'ai-dev-tools.factory')`,
    ).all();
    expect(gone.results).toEqual([]);
    const orders = await env.DB.prepare(
      `SELECT id FROM subcategories
       WHERE id IN ('app.design', 'app.design-ref', 'app.asset', 'app.launcher',
                    'ai-dev-tools.orchestrate', 'ai-dev-tools.cloud-fleet', 'ai-dev-tools.teamwork', 'ai-dev-tools.harness')
       ORDER BY category_id, sort_order`,
    ).all<{ id: string }>();
    expect(orders.results.map((row) => row.id)).toEqual([
      "ai-dev-tools.orchestrate",
      "ai-dev-tools.cloud-fleet",
      "ai-dev-tools.teamwork",
      "ai-dev-tools.harness",
      "app.design",
      "app.design-ref",
      "app.asset",
      "app.launcher",
    ]);
    const clashes = await env.DB.prepare(
      `SELECT category_id, sort_order FROM subcategories WHERE category_id IN ('app', 'ai-dev-tools')
       GROUP BY category_id, sort_order HAVING COUNT(*) > 1`,
    ).all();
    expect(clashes.results).toEqual([]);
  });
  it("0014 は、利用者がまとめ先の名前を変えていたら、記法をまとめない", async () => {
    const review = migrations.find((item) => item.name.startsWith("0014"));
    const at = "2027-01-02T00:00:00.000Z";
    await env.DB.batch([
      env.DB.prepare("UPDATE subcategories SET name = 'チームのデザイン規約' WHERE id = 'frontend.pattern'"),
      env.DB.prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
         VALUES ('language.markup', 'frontend', '画面の書き方の記法', 3, 'user', 1, ?1)`,
      ).bind(at),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, status, status_by, category_id, classified_by, created_at, updated_at)
         VALUES ('ripple', 'Ripple', 'ripple', 'unrated', 'model', 'frontend', 'user', ?1, ?1)`,
      ).bind(at),
      env.DB.prepare("INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES ('ripple', 'language.markup')"),
    ]);

    await env.DB.batch((review?.queries ?? []).map((query) => env.DB.prepare(query)));

    const placed = await env.DB.prepare(
      "SELECT s.name FROM tech_subcategories ts JOIN subcategories s ON s.id = ts.subcategory_id WHERE ts.tech_id = 'ripple'",
    ).all();
    expect(placed.results).toEqual([{ name: "画面の書き方の記法" }]);
  });
});

async function rows() {
  const techs = await db.prepare("SELECT * FROM techs ORDER BY id").all();
  const links = await db.prepare("SELECT tech_id, subcategory_id FROM tech_subcategories ORDER BY tech_id").all();
  return { techs: techs.results, links: links.results };
}

// 0015 でなくした大分類。0013 はこれがある時点の migration なので、作り直してから流す。
function externalApi(at: string): D1PreparedStatement {
  return env.DB
    .prepare("INSERT OR IGNORE INTO categories (id, name, sort_order, created_at) VALUES ('external-api', '外部サービス・API', 6, ?)")
    .bind(at);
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
