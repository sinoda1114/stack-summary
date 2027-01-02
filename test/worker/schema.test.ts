import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { provisionalCategoryGuidance, subcategoryExamples } from "../../src/worker/ai/category-guidance";
import { isClefChoiceId } from "../../src/worker/ai/clef";

const TABLES = [
  "categories",
  "imports",
  "memo_mentions",
  "memo_similars",
  "memo_tags",
  "memo_techs",
  "memo_urls",
  "memos",
  "skipped_tech_names",
  "subcategories",
  "tags",
  "tech_aliases",
  "tech_relations",
  "tech_statuses",
  "tech_subcategories",
  "tech_tags",
  "techs",
] as const;

const CATEGORIES = [
  { id: "language", name: "言語・実行環境・ライブラリ", sort_order: 1 },
  { id: "frontend", name: "フロントエンドの土台", sort_order: 2 },
  { id: "ui", name: "UI 部品・描画", sort_order: 3 },
  { id: "design", name: "デザイン・映像", sort_order: 4 },
  { id: "app-build", name: "アプリの枠組み", sort_order: 5 },
  { id: "backend", name: "バックエンド・組み込む機能", sort_order: 6 },
  { id: "database", name: "データベース・データ", sort_order: 7 },
  { id: "infra", name: "インフラ", sort_order: 8 },
  { id: "devops", name: "運用・DevOps", sort_order: 9 },
  { id: "security", name: "セキュリティ", sort_order: 10 },
  { id: "dev-tools", name: "開発ツール", sort_order: 11 },
  { id: "ai-dev-tools", name: "AI コーディング", sort_order: 12 },
  { id: "ai-app", name: "AI アプリ開発", sort_order: 13 },
  { id: "ai-model", name: "AI モデル・手法", sort_order: 14 },
  { id: "app", name: "ふだん使うアプリ", sort_order: 15 },
  { id: "reference", name: "資料", sort_order: 16 },
] as const;

describe("D1 の初期スキーマ", () => {
  it("仕様の表ができる", async () => {
    const listed = await env.DB.prepare(
      `SELECT name
       FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
         AND name NOT GLOB '_*'
         AND name != 'd1_migrations'
       ORDER BY name`,
    ).all<{ name: string }>();

    expect(listed.results.map((row) => row.name)).toEqual([...TABLES]);
  });

  it("大分類が 16 個、要件の名前と並びで入る", async () => {
    const listed = await env.DB.prepare(
      "SELECT id, name, sort_order FROM categories ORDER BY sort_order",
    ).all<{ id: string; name: string; sort_order: number }>();

    expect(listed.results).toEqual([...CATEGORIES]);
  });

  it("小分類 171 個が確認済みで入り、AI に渡す例の一覧とそろう", async () => {
    const listed = await env.DB.prepare(
      "SELECT id, category_id FROM subcategories WHERE reviewed = 1 ORDER BY id",
    ).all<{ id: string; category_id: string }>();

    expect(listed.results).toHaveLength(171);
    expect(listed.results.map((row) => row.id)).toEqual(Object.keys(subcategoryExamples).sort());
    expect(listed.results.every((row) => isClefChoiceId(row.id))).toBe(true);
    expect(new Set(listed.results.map((row) => row.category_id)).size).toBe(16);
    expect(provisionalCategoryGuidance.map(({ id, name }) => ({ id, name }))).toEqual(
      CATEGORIES.map(({ id, name }) => ({ id, name })),
    );
  });

  it("見直した小分類が、新しい名前、大分類、並びで入る", async () => {
    const named = await env.DB.prepare(
      `SELECT id, category_id, name FROM subcategories
       WHERE id IN ('backend.web', 'dev-tools.browser-test', 'dev-tools.computer-use', 'devops.monitoring', 'infra.hosting', 'infra.vps', 'devops.log', 'ai-dev-tools.orchestrate', 'ai-dev-tools.ade', 'ai-app.framework', 'external-api.payment', 'frontend.ui')
       ORDER BY id`,
    ).all<{ id: string; category_id: string; name: string }>();
    expect(named.results).toEqual([
      { id: "ai-app.framework", category_id: "ai-app", name: "エージェントのフレームワーク・SDK" },
      { id: "ai-dev-tools.ade", category_id: "ai-dev-tools", name: "ADE(並列エージェントの作業環境)" },
      { id: "backend.web", category_id: "backend", name: "バックエンドフレームワーク" },
      { id: "dev-tools.browser-test", category_id: "dev-tools", name: "E2E テスト" },
      { id: "dev-tools.computer-use", category_id: "dev-tools", name: "Computer Use" },
      { id: "devops.monitoring", category_id: "devops", name: "監視・ログ・エラー追跡" },
      { id: "external-api.payment", category_id: "backend", name: "決済・課金" },
      { id: "frontend.ui", category_id: "ui", name: "UI 部品集" },
      { id: "infra.hosting", category_id: "infra", name: "アプリのホスティング" },
      { id: "infra.vps", category_id: "infra", name: "VPS・クラウド基盤" },
    ]);

    const orders = await env.DB.prepare(
      "SELECT category_id, sort_order, COUNT(*) AS n FROM subcategories GROUP BY category_id, sort_order HAVING n > 1",
    ).all();
    expect(orders.results).toEqual([]);

    const visual = await env.DB.prepare(
      "SELECT id FROM subcategories WHERE id IN ('frontend.motion', 'frontend.three', 'frontend.chart') ORDER BY sort_order",
    ).all<{ id: string }>();
    expect(visual.results.map((row) => row.id)).toEqual(["frontend.motion", "frontend.three", "frontend.chart"]);
  });
});
