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
  "subcategories",
  "tags",
  "tech_aliases",
  "tech_relations",
  "tech_subcategories",
  "tech_tags",
  "techs",
] as const;

const CATEGORIES = [
  { id: "language", name: "言語・実行環境", sort_order: 1 },
  { id: "frontend", name: "フロントエンド", sort_order: 2 },
  { id: "app-build", name: "アプリの枠組み", sort_order: 3 },
  { id: "backend", name: "バックエンド", sort_order: 4 },
  { id: "database", name: "データベース・データ", sort_order: 5 },
  { id: "infra", name: "インフラ", sort_order: 6 },
  { id: "devops", name: "運用・DevOps", sort_order: 7 },
  { id: "security", name: "セキュリティ", sort_order: 8 },
  { id: "external-api", name: "外部サービス・API", sort_order: 9 },
  { id: "ai-model", name: "AI モデル", sort_order: 10 },
  { id: "ai-dev-tools", name: "AI コーディング", sort_order: 11 },
  { id: "ai-app", name: "AI アプリ開発", sort_order: 12 },
  { id: "dev-tools", name: "開発ツール", sort_order: 13 },
  { id: "app", name: "アプリ・機材", sort_order: 14 },
  { id: "reference", name: "用語・資料", sort_order: 15 },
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

  it("大分類が 15 個、要件の名前と並びで入る", async () => {
    const listed = await env.DB.prepare(
      "SELECT id, name, sort_order FROM categories ORDER BY sort_order",
    ).all<{ id: string; name: string; sort_order: number }>();

    expect(listed.results).toEqual([...CATEGORIES]);
  });

  it("小分類 149 個が確認済みで入り、AI に渡す例の一覧とそろう", async () => {
    const listed = await env.DB.prepare(
      "SELECT id, category_id FROM subcategories WHERE reviewed = 1 ORDER BY id",
    ).all<{ id: string; category_id: string }>();

    expect(listed.results).toHaveLength(149);
    expect(listed.results.map((row) => row.id)).toEqual(Object.keys(subcategoryExamples).sort());
    expect(listed.results.every((row) => isClefChoiceId(row.id))).toBe(true);
    expect(new Set(listed.results.map((row) => row.category_id)).size).toBe(15);
    expect(provisionalCategoryGuidance.map(({ id, name }) => ({ id, name }))).toEqual(
      CATEGORIES.map(({ id, name }) => ({ id, name })),
    );
  });
});
