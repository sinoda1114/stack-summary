import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { EMPTY_INQUIRY_ANSWER, inquireStack } from "../../src/worker/ai/inquire";
import { inquireSystemPrompt } from "../../src/worker/ai/prompts/inquire.v3";
import {
  type StructuredGenerateRequest,
  type StructuredGenerator,
} from "../../src/worker/ai/model-output";
import { loadInquiryContext } from "../../src/worker/db/inquiry-context";

describe("メモと技術への問い合わせ", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM memo_techs"),
      env.DB.prepare("DELETE FROM memo_mentions"),
      env.DB.prepare("DELETE FROM memo_tags"),
      env.DB.prepare("DELETE FROM memo_urls"),
      env.DB.prepare("DELETE FROM memo_similars"),
      env.DB.prepare("DELETE FROM tech_relations"),
      env.DB.prepare("DELETE FROM tech_subcategories"),
      env.DB.prepare("DELETE FROM tech_tags"),
      env.DB.prepare("DELETE FROM tech_aliases"),
      env.DB.prepare("DELETE FROM memos"),
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare("DELETE FROM subcategories WHERE category_id = 'test-lang'"),
      env.DB.prepare("DELETE FROM categories WHERE id = 'test-lang'"),
      env.DB.prepare("DELETE FROM tags"),
      env.DB.prepare("DELETE FROM imports"),
    ]);
  });

  it("一覧が空ならモデルを呼ばず、まだ無いと答える", async () => {
    const generator = scripted([]);
    const context = await loadInquiryContext(env.DB, "Hono はどう？");
    await expect(
      inquireStack(generator.generator, {
        model: "test-model-light",
        question: "何を採用している？",
        context,
      }),
    ).resolves.toEqual({ answer: EMPTY_INQUIRY_ANSWER });
    expect(generator.requests).toEqual([]);
  });

  it("軽いモデルへ質問とメモと技術を渡し、長い本文は切る", async () => {
    await insertMemo({
      title: "Hono のメモ",
      body: `${"あ".repeat(2050)}末尾`,
      memoDate: "2026-10-01",
      createdAt: "2026-10-01T00:00:00.000Z",
    });
    await insertTech({
      name: "Hono",
      status: "watching",
      reason: "試している",
      updatedAt: "2026-10-02T00:00:00.000Z",
    });
    const context = await loadInquiryContext(env.DB, "Hono はどう？");
    expect(context.detailTruncated).toBe(true);
    expect(context.memos[0]?.body.endsWith("…")).toBe(true);
    expect(context.memos[0]?.body).not.toContain("末尾");
    expect(context.techs).toEqual([
      { name: "Hono", category: null, status: "様子見", reason: "試している" },
    ]);

    const generator = scripted([JSON.stringify({ answer: "様子見です" })]);
    const answer = await inquireStack(generator.generator, {
      model: "test-model-light",
      question: "Hono はどうしている？",
      context,
    });
    expect(answer).toEqual({ answer: "様子見です" });
    expect(generator.requests[0]?.model).toBe("test-model-light");
    expect(generator.requests[0]?.system).toBe(inquireSystemPrompt);
    expect(generator.requests[0]?.contents).toContain("Hono のメモ");
    expect(generator.requests[0]?.contents).toContain("Hono はどうしている？");
    expect(generator.requests[0]?.contents).toContain("様子見");
    expect(generator.requests[0]?.contents).toContain('"detailTruncated":true');
  });

  it("質問に近いメモが無ければ新しい方だけ渡し、切れたことと全体の件数を伝える", async () => {
    for (let index = 0; index < 41; index += 1) {
      await insertMemo({
        title: `題${index}`,
        body: "本文",
        memoDate: null,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
      });
    }
    const context = await loadInquiryContext(env.DB, "Hono はどう？");
    expect(context.memoTruncated).toBe(true);
    expect(context.memoTotal).toBe(41);
    expect(context.memos).toHaveLength(40);
    expect(context.memos[0]?.title).toBe("題40");
    expect(context.memos.some((memo) => memo.title === "題0")).toBe(false);
    expect(context.detailTruncated).toBe(false);
  });

  it("上限より古くても、質問に近いメモと技術を先に渡す", async () => {
    const day = (index: number) => new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
    await insertMemo({
      title: "みかん便",
      body: "配送データは Ｄ1 に置くことにした",
      memoDate: null,
      createdAt: day(0),
    });
    await insertTech({ name: "PostgreSQL", status: "watching", reason: "", updatedAt: day(0) });
    await env.DB.prepare(
      `INSERT INTO tech_aliases (tech_id, alias, alias_key, source)
       SELECT id, 'ポスグレ', 'ポスグレ', 'user' FROM techs`,
    ).run();
    for (let index = 1; index <= 85; index += 1) {
      await insertMemo({
        title: `題${index}`,
        body: "画面のデータを保存した",
        memoDate: null,
        createdAt: day(index),
      });
      await insertTech({
        name: `tech-${index}`,
        status: "watching",
        reason: "",
        updatedAt: day(index),
      });
    }
    const titles = async (question: string) =>
      (await loadInquiryContext(env.DB, question)).memos.map((memo) => memo.title);
    await expect(titles("みかん便のデータはどこに保存？")).resolves.toContain("みかん便");
    await expect(titles("D1 で画面のデータを保存した理由は？")).resolves.toContain("みかん便");
    // 新しい順は崩さず、新しい 10 件は必ず残す。
    const found = await titles("みかん便のデータはどこに保存？");
    expect(found.slice(0, 10)).toEqual(
      Array.from({ length: 10 }, (_, index) => `題${85 - index}`),
    );
    expect(found.at(-1)).toBe("みかん便");
    const techs = await loadInquiryContext(env.DB, "ポスグレはどうしている？");
    expect(techs.techs.at(-1)?.name).toBe("PostgreSQL");
    expect(techs.techTotal).toBe(86);
  });

  it("小分類の名前で聞くと、上限より古い技術も、分類を付けて渡す", async () => {
    const day = (index: number) => new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
    for (const [index, name] of ["Lean", "Bend", "Bun"].entries()) {
      await insertTech({ name, status: "watching", reason: "", updatedAt: day(index) });
    }
    for (let index = 10; index < 95; index += 1) {
      await insertTech({ name: `tech-${index}`, status: "watching", reason: "", updatedAt: day(index) });
    }
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO categories (id, name, sort_order, created_at) VALUES ('test-lang', '試験用の言語', 900, ?)",
      ).bind(day(0)),
      ...["形式検証", "AI 向け言語"].map((name, index) =>
        env.DB.prepare(
          `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, created_at)
           VALUES (?, 'test-lang', ?, ?, 'user', ?)`,
        ).bind(`test-sub-${index}`, name, index, day(0)),
      ),
      env.DB.prepare("UPDATE techs SET category_id = 'test-lang' WHERE name IN ('Lean', 'Bend', 'Bun')"),
      env.DB.prepare(
        `INSERT INTO tech_subcategories (tech_id, subcategory_id)
         SELECT id, 'test-sub-0' FROM techs WHERE name IN ('Lean', 'Bend')
         UNION ALL SELECT id, 'test-sub-1' FROM techs WHERE name = 'Bend'`,
      ),
    ]);

    const { techs } = await loadInquiryContext(env.DB, "形式検証の小分類に入っている技術は？");
    const categoryOf = (name: string) => techs.find((tech) => tech.name === name)?.category;
    expect(categoryOf("Lean")).toBe("試験用の言語 > 形式検証");
    expect(categoryOf("Bend")).toBe("試験用の言語 > 形式検証、試験用の言語 > AI 向け言語");
    expect(categoryOf("tech-94")).toBeNull();

    // 小分類が無い技術は、大分類だけを渡す。
    const byCategory = await loadInquiryContext(env.DB, "試験用の言語は？");
    expect(byCategory.techs.find((tech) => tech.name === "Bun")?.category).toBe("試験用の言語");
  });

  it("よくある言い回しだけが同じメモで、質問の話題のメモを押し出さない", async () => {
    await insertMemo({
      title: "配送の方針",
      body: "配送は翌日にまとめる",
      memoDate: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    for (let index = 0; index < 60; index += 1) {
      await insertMemo({
        title: `相談${index}`,
        body: "これについて教えてください",
        memoDate: null,
        createdAt: new Date(Date.UTC(2026, 1, 1, 0, index)).toISOString(),
      });
    }
    const context = await loadInquiryContext(env.DB, "配送について教えてください");
    expect(context.memos.at(-1)?.title).toBe("配送の方針");
  });

  it("同じ日時のメモは id の昇順で 40 件に切る", async () => {
    const createdAt = "2026-10-01T00:00:00.000Z";
    for (let index = 0; index < 41; index += 1) {
      await insertMemo({
        id: `memo-${String(index).padStart(2, "0")}`,
        title: `題${String(index).padStart(2, "0")}`,
        body: "本文",
        memoDate: null,
        createdAt,
      });
    }
    const context = await loadInquiryContext(env.DB, "Hono はどう？");
    expect(context.memoTruncated).toBe(true);
    expect(context.memos[0]?.title).toBe("題00");
    expect(context.memos[39]?.title).toBe("題39");
    expect(context.memos.some((memo) => memo.title === "題40")).toBe(false);
  });
});

function scripted(responses: readonly string[]): {
  generator: StructuredGenerator;
  requests: StructuredGenerateRequest[];
} {
  const requests: StructuredGenerateRequest[] = [];
  return {
    requests,
    generator: {
      async generate(next: StructuredGenerateRequest): Promise<string> {
        requests.push(next);
        const response = responses[requests.length - 1];
        if (response === undefined) {
          throw new Error("モックの応答が足りません");
        }
        return response;
      },
    },
  };
}

async function insertMemo(input: {
  id?: string;
  title: string;
  body: string;
  memoDate: string | null;
  createdAt: string;
}): Promise<void> {
  const importId = crypto.randomUUID();
  const memoId = input.id ?? crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO imports (id, raw_text, raw_hash, status, created_at, updated_at)
       VALUES (?, ?, ?, 'done', ?, ?)`,
    ).bind(importId, input.body, crypto.randomUUID(), input.createdAt, input.createdAt),
    env.DB.prepare(
      `INSERT INTO memos (id, import_id, title, body, memo_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(memoId, importId, input.title, input.body, input.memoDate, input.createdAt),
  ]);
}

async function insertTech(input: {
  name: string;
  status: string;
  reason: string;
  updatedAt: string;
}): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO techs (
       id, name, name_key, status, status_by, reason, reason_by, created_at, updated_at
     ) VALUES (?, ?, ?, ?, 'user', ?, 'user', ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      input.name,
      input.name.toLowerCase(),
      input.status,
      input.reason,
      input.updatedAt,
      input.updatedAt,
    )
    .run();
}
