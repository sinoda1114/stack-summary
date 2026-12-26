import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { InvalidModelOutput } from "../../src/worker/ai/model-output";
import type { RelationJudge } from "../../src/worker/ai/relation-judge";
import type { ImportRunner } from "../../src/worker/workflows/import-steps";
import { relateSavedMemos } from "../../src/worker/workflows/relate-techs";

const NOW = "2026-10-10T00:00:00.000Z";
const FIRST = { id: "memo-1", title: "最初のメモ", body: "Hono は Workers で動く", urls: [] };
const SECOND = { id: "memo-2", title: "次のメモ", body: "Astro は Vite を使う", urls: [] };
const RUNS_ON: RelationJudge = { judge: async () => "runs_on" };

describe("取り込んだメモの技術同士の関係", () => {
  beforeEach(async () => {
    await env.DB.batch(
      ["tech_relations", "memo_techs", "tech_aliases", "techs", "memos", "imports"].map((table) =>
        env.DB.prepare(`DELETE FROM ${table}`),
      ),
    );
    await env.DB.prepare(
      `INSERT INTO imports (id, raw_text, raw_hash, status, created_at, updated_at)
       VALUES ('import-1', '原文', 'hash', 'processing', ?1, ?1)`,
    )
      .bind(NOW)
      .run();
    await insertMemo(FIRST, ["hono", "workers"]);
    await insertMemo(SECOND, ["astro", "vite"]);
  });

  it("関係の候補を読めなかったメモだけを飛ばし、残りのメモは続ける", async () => {
    await relateSavedMemos(runner({ broken: FIRST.title }), RUNS_ON, [FIRST, SECOND]);
    expect(await pairs()).toEqual(["astro>vite"]);
  });

  it("関係の種類を決められなかった組だけを飛ばす", async () => {
    const judge: RelationJudge = {
      async judge(input) {
        if (input.from.name === "hono") {
          throw new InvalidModelOutput();
        }
        return "runs_on";
      },
    };
    await relateSavedMemos(runner({}), judge, [FIRST, SECOND]);
    expect(await pairs()).toEqual(["astro>vite"]);
  });

  it("通信などほかの失敗は、ステップごとやり直せるよう投げる", async () => {
    const judge: RelationJudge = {
      judge: () => Promise.reject(new Error("通信に失敗しました")),
    };
    await expect(relateSavedMemos(runner({}), judge, [FIRST])).rejects.toThrow("通信に失敗しました");
  });
});

function runner(options: { broken?: string }): ImportRunner {
  return {
    db: env.DB,
    generator: {
      async generate(request) {
        if (options.broken !== undefined && request.contents.includes(options.broken)) {
          return "JSON ではない文";
        }
        const { techs } = JSON.parse(request.contents) as { techs: { name: string }[] };
        return JSON.stringify({ pairs: [{ fromName: techs[0]?.name, toName: techs[1]?.name }] });
      },
    },
    modelLight: "light",
    modelHeavy: "heavy",
    now: NOW,
    classifier: { version: "test", classify: () => Promise.reject(new Error("使わない")) },
    relationJudge: RUNS_ON,
  };
}

async function insertMemo(memo: { id: string; title: string; body: string }, techs: readonly string[]) {
  await env.DB.prepare(
    `INSERT INTO memos (id, import_id, title, body, created_at)
     VALUES (?1, 'import-1', ?2, ?3, ?4)`,
  )
    .bind(memo.id, memo.title, memo.body, NOW)
    .run();
  for (const name of techs) {
    await env.DB.batch([
      env.DB
        .prepare("INSERT INTO techs (id, name, name_key, created_at, updated_at) VALUES (?1, ?1, ?1, ?2, ?2)")
        .bind(name, NOW),
      env.DB
        .prepare("INSERT INTO tech_aliases (alias_key, alias, tech_id, source) VALUES (?1, ?1, ?1, 'model')")
        .bind(name),
      env.DB
        .prepare("INSERT INTO memo_techs (memo_id, tech_id, relation) VALUES (?, ?, 'subject')")
        .bind(memo.id, name),
    ]);
  }
}

async function pairs(): Promise<string[]> {
  const rows = await env.DB.prepare(
    "SELECT from_tech_id || '>' || to_tech_id AS pair FROM tech_relations ORDER BY pair",
  ).all<{ pair: string }>();
  return rows.results.map((row) => row.pair);
}
