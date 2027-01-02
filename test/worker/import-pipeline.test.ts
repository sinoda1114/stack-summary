import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  InvalidModelOutput,
  type StructuredGenerateRequest,
  type StructuredGenerator,
} from "../../src/worker/ai/model-output";
import type { Classifier } from "../../src/worker/ai/classifier";
import type { RelationJudge } from "../../src/worker/ai/relation-judge";
import type { ClefDecider } from "../../src/worker/ai/clef";
import {
  CLEF_CLASSIFY_VERSION,
  clefClassifier,
} from "../../src/worker/ai/clef-classifier";
import { findImportById, insertQueuedImport, updateImport } from "../../src/worker/db/imports";
import { loadOverview } from "../../src/worker/db/overview";
import { patchTech } from "../../src/worker/db/tech-detail";
import { aliasKey } from "../../src/worker/ingest/normalize";
import {
  createImport,
  nextWorkflowId,
  reprocessImport,
  type ImportWorkflowClient,
} from "../../src/worker/routes/imports";
import {
  IMPORT_STEP_RETRY,
} from "../../src/worker/workflows/import-steps";
import {
  executeImport,
  type ImportStepRunner,
} from "../../src/worker/workflows/import-run";
import type { ImportRunner } from "../../src/worker/workflows/import-steps";
import type { ImportWorkflowParams } from "../../src/worker/workflows/import-workflow";

const NOW = "2026-10-10T00:00:00.000Z";

describe("取り込み", () => {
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
      env.DB.prepare("DELETE FROM tags"),
      env.DB.prepare("DELETE FROM subcategories"),
      env.DB.prepare("DELETE FROM imports"),
    ]);
  });

  it("後の取り込みで AI が分類を決めきれなくても、前に付いた分類は残る", async () => {
    await insertSubcategory("sub-hono", "backend", "Web フレームワーク");
    const rows = async () => {
      const found = await env.DB.prepare(
        `SELECT t.category_id, t.classified_by, ts.subcategory_id
         FROM techs t
         LEFT JOIN tech_subcategories ts ON ts.tech_id = t.id`,
      ).all();
      return found.results;
    };
    const first = await queue("Hono がよい");
    await executeImport(
      immediateStep(),
      runner(
        scripted([
          splitBody("Hono がよい", 0),
          extractBody("Hono", "subject", [], "Cloudflare"),
        ]).generator,
        clefClassifier(choiceDecider("sub-hono")),
      ),
      first,
    );
    const classified = [
      { category_id: "backend", classified_by: "model", subcategory_id: "sub-hono" },
    ];
    expect(await rows()).toEqual(classified);

    const second = await queue("Hono をまた見た");
    await executeImport(
      immediateStep(),
      runner(
        scripted([
          splitBody("Hono をまた見た", 0),
          extractBody("Hono", "subject", [], "Cloudflare"),
        ]).generator,
        clefClassifier(choiceDecider("unclassified")),
      ),
      second,
    );
    expect((await findImportById(env.DB, second))?.status).toBe("done");
    expect(await rows()).toEqual(classified);
  });

  it("後の取り込みで AI が同じ大分類だけを選んでも、前に付いた小分類は残る", async () => {
    await insertSubcategory("sub-hono", "backend", "Web フレームワーク");
    const importHono = async (text: string, categoryId: string, subcategoryIds: string[]) =>
      executeImport(
        immediateStep(),
        runner(scripted([splitBody(text, 0), extractBody("Hono", "subject", [], "Cloudflare")]).generator, {
          version: "test",
          async classify() {
            return {
              categoryId,
              subcategories: subcategoryIds.map((subcategoryId) => ({ kind: "existing", subcategoryId })),
              confidence: 1,
            };
          },
        }),
        await queue(text),
      );
    const placed = async () =>
      (
        await env.DB.prepare(
          `SELECT t.category_id, ts.subcategory_id FROM techs t
           LEFT JOIN tech_subcategories ts ON ts.tech_id = t.id`,
        ).all()
      ).results;

    await importHono("Hono がよい", "backend", ["sub-hono"]);
    await importHono("Hono をまた見た", "backend", []);
    expect(await placed()).toEqual([{ category_id: "backend", subcategory_id: "sub-hono" }]);

    await importHono("Hono は画面にも使う", "frontend", []);
    expect(await placed()).toEqual([{ category_id: "frontend", subcategory_id: null }]);
  });

  it("利用者が分類した技術は、後の取り込みで AI に聞かず、分類も変えない", async () => {
    await insertSubcategory("sub-user", "backend", "利用者が選ぶ小分類");
    await insertSubcategory("sub-model", "backend", "AI が選ぶ小分類");
    let asked = 0;
    const importHono = async (text: string) =>
      executeImport(
        immediateStep(),
        runner(scripted([splitBody(text, 0), extractBody("Hono", "subject", [], "Cloudflare")]).generator, {
          version: "test",
          async classify() {
            asked += 1;
            return { categoryId: "backend", subcategories: [{ kind: "existing", subcategoryId: "sub-model" }], confidence: 1 };
          },
        }),
        await queue(text),
      );
    await importHono("Hono がよい");
    await classifyByUser("Hono", "sub-user");
    await importHono("Hono をまた見た");

    expect(asked).toBe(1);
    expect(await classificationOf("Hono")).toEqual([{ classified_by: "user", subcategory_id: "sub-user" }]);
  });

  it("AI の答えを待つ間に利用者が分類したら、利用者の分類を残す", async () => {
    await insertSubcategory("sub-user", "backend", "利用者が選ぶ小分類");
    await insertSubcategory("sub-model", "backend", "AI が選ぶ小分類");
    await executeImport(
      immediateStep(),
      runner(scripted([splitBody("題", 0), extractBody("Hono", "subject", [], "Cloudflare")]).generator, {
        version: "test",
        async classify() {
          await classifyByUser("Hono", "sub-user");
          return { categoryId: "backend", subcategories: [{ kind: "existing", subcategoryId: "sub-model" }], confidence: 1 };
        },
      }),
      await queue("Hono がよい"),
    );
    expect(await classificationOf("Hono")).toEqual([{ classified_by: "user", subcategory_id: "sub-user" }]);
  });

  it("別の取り込みに正式名だけで出ても、前の別名とタグは残り、略称が二重登録にならない", async () => {
    const importTechs = async (text: string, name: string, aliases: string[], vendor: string) =>
      executeImport(
        immediateStep(),
        runner(scripted([splitBody(text, 0), extractBody(name, "subject", aliases, vendor)]).generator),
        await queue(text),
      );
    await offerTags(["Cloudflare", "Edge"]);
    await importTechs("Cloudflare Workers（CFW）を使う", "Cloudflare Workers", ["CFW"], "Cloudflare");
    await importTechs("Cloudflare Workers をまた見た", "Cloudflare Workers", ["workerd"], "Edge");
    await importTechs("CFW が速い", "CFW", [], "Cloudflare");

    const techs = await env.DB.prepare("SELECT name FROM techs WHERE id <> 'holder'").all();
    expect(techs.results).toEqual([{ name: "Cloudflare Workers" }]);
    const aliases = await env.DB.prepare("SELECT alias FROM tech_aliases ORDER BY alias_key").all();
    expect(aliases.results).toEqual([{ alias: "CFW" }, { alias: "Cloudflare Workers" }, { alias: "workerd" }]);
    const tags = await env.DB.prepare(
      "SELECT g.name FROM tech_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.tech_id <> 'holder' ORDER BY g.name",
    ).all();
    expect(tags.results).toEqual([{ name: "Cloudflare" }, { name: "Edge" }]);
  });

  it("AI には今あるタグを渡し、一覧に無い名前は捨て、表記の違いは今のタグにそろえる", async () => {
    await offerTags(["Cloudflare", "オープンソース"]);
    const script = scripted([
      splitBody("題", 0),
      JSON.stringify({
        techs: [
          { name: "Hono", relation: "subject", aliases: [], tags: ["cloudflare", "オープンソース", "Web framework"] },
        ],
      }),
    ]);
    await executeImport(immediateStep(), runner(script.generator), await queue("Hono がよい"));
    expect(script.requests[1]?.system).toContain("- Cloudflare");
    expect(await tagsOf("Hono")).toEqual(["Cloudflare", "オープンソース"]);
    expect((await env.DB.prepare("SELECT name FROM tags ORDER BY name").all()).results).toEqual([
      { name: "Cloudflare" },
      { name: "オープンソース" },
    ]);
  });

  it("利用者がタグを決めた技術では、AI のタグを足さず、同じ取り込みのやり直しで前の AI のタグを外す", async () => {
    await offerTags(["Cloudflare", "Edge", "Workers"]);
    const importHono = async (importId: string, text: string, tag: string) =>
      executeImport(
        immediateStep(),
        runner(scripted([splitBody(text, 0), extractBody("Hono", "subject", [], tag)]).generator),
        importId,
      );
    const first = await queue("Hono がよい");
    await importHono(first, "Hono がよい", "Edge");
    await env.DB.prepare(
      "INSERT INTO tech_tags (tech_id, tag_id, source) SELECT id, 'Cloudflare', 'user' FROM techs WHERE name = 'Hono'",
    ).run();
    expect(await tagsOf("Hono")).toEqual(["Cloudflare", "Edge"]);

    await importHono(first, "Hono がよい", "Workers");
    expect(await tagsOf("Hono")).toEqual(["Cloudflare"]);

    await importHono(await queue("Hono をまた見た"), "Hono をまた見た", "Edge");
    expect(await tagsOf("Hono")).toEqual(["Cloudflare"]);
  });

  it("分類の答えが形に合わない技術があっても、取り込みを終えて名前を残す", async () => {
    const importId = await queue("Hono がよい");
    const step = immediateStep();
    await executeImport(
      step,
      runner(
        scripted([
          splitBody("Hono がよい", 0),
          extractBody("Hono", "subject", [], "Cloudflare"),
        ]).generator,
        {
          version: "test",
          async classify() {
            throw new InvalidModelOutput();
          },
        },
      ),
      importId,
    );
    const stored = await findImportById(env.DB, importId);
    expect(stored?.status).toBe("done");
    expect(stored?.error).toBe("分類できませんでした: Hono");
    expect(step.names).toContain("classify:0");
  });

  it("モックの分割・抽出・分類でメモと未評価の技術を作る", async () => {
    await insertSubcategory("sub-hono", "backend", "Web フレームワーク");
    const importId = await queue("Hono がよい\nhttps://hono.dev");
    const step = immediateStep();
    const script = scripted([
      splitBody("題", 1),
      extractBody("Hono", "subject", ["honojs"], "Cloudflare"),
    ]);
    await executeImport(
      step,
      runner(script.generator, clefClassifier(choiceDecider("sub-hono"))),
      importId,
    );

    expect(step.configs.every((config) => config.retries.limit === 3)).toBe(true);
    expect(IMPORT_STEP_RETRY.retries).toEqual({
      limit: 3,
      delay: "1 second",
      backoff: "exponential",
    });
    const stored = await findImportById(env.DB, importId);
    expect(stored?.status).toBe("done");
    expect(stored?.skippedCount).toBe(1);
    expect(stored?.memoCount).toBe(1);
    const tech = await env.DB.prepare(
      `SELECT t.name, t.status, t.status_by, t.category_id, t.classified_by, t.prompt_version,
              ts.subcategory_id
       FROM techs t
       JOIN tech_subcategories ts ON ts.tech_id = t.id`,
    ).first<{
      name: string;
      status: string;
      status_by: string;
      category_id: string;
      classified_by: string;
      prompt_version: string;
      subcategory_id: string;
    }>();
    expect(tech).toEqual({
      name: "Hono",
      status: "unrated",
      status_by: "model",
      category_id: "backend",
      classified_by: "model",
      prompt_version: CLEF_CLASSIFY_VERSION,
      subcategory_id: "sub-hono",
    });
    const alias = await env.DB.prepare(
      "SELECT alias_key FROM tech_aliases WHERE alias_key = 'honojs'",
    ).first();
    expect(alias).not.toBeNull();
    expect(script.requests.map((request) => request.model)).toEqual([
      "test-model-heavy",
      "test-model-light",
    ]);
    const overview = await loadOverview(env.DB, {
      status: null,
      tag: null,
      q: null,
    });
    const backend = overview.find((category) => category.id === "backend");
    const group = backend?.subcategories.find((item) => item.id === "sub-hono");
    expect(group?.techs.map((item) => item.name)).toEqual(["Hono"]);
  });

  it("本文があるメモの URL が重なっても同一にせず、似たメモにする", async () => {
    const first = await queue("一つ目 https://example.com/a を見た");
    const second = await queue("二つ目 https://example.com/a も見た");
    await executeImport(
      immediateStep(),
      runner(scripted([splitBody("題", 0), emptyExtract()]).generator),
      first,
    );
    await executeImport(
      immediateStep(),
      runner(scripted([splitBody("題", 0), emptyExtract()]).generator),
      second,
    );
    const memos = await env.DB.prepare("SELECT id FROM memos").all();
    expect(memos.results).toHaveLength(2);
    const similars = await env.DB.prepare("SELECT memo_id FROM memo_similars").all();
    expect(similars.results.length).toBeGreaterThan(0);
  });

  it("URL だけのメモは url_set_hash で 1 行にする", async () => {
    const body = "https://example.com/b\nhttps://example.com/a";
    const first = await queue(body);
    const second = await queue(`出典違い\n${body}`);
    const split = JSON.stringify({
      memos: [{ title: "links", from: 1, to: 2, memoDate: null }],
      skippedCount: 0,
    });
    const splitAfterHeading = JSON.stringify({
      memos: [{ title: "links", from: 2, to: 3, memoDate: null }],
      skippedCount: 1,
    });
    await executeImport(immediateStep(), runner(scripted([split, emptyExtract()]).generator), first);
    await executeImport(immediateStep(), runner(scripted([splitAfterHeading, emptyExtract()]).generator), second);
    const memos = await env.DB.prepare("SELECT id FROM memos").all();
    expect(memos.results).toHaveLength(1);
  });

  it("不正な JSON のあとは failed を書く", async () => {
    const importId = await queue("壊れた出力");
    await executeImport(immediateStep(), runner(scripted(["{", "{"]).generator), importId);
    const stored = await findImportById(env.DB, importId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toContain("モデルの出力が不正です");
    const techs = await env.DB.prepare("SELECT id FROM techs").all();
    expect(techs.results).toHaveLength(0);
  });

  it("再処理は利用者の別名と分類と既存の関係を残し、モデルの別名だけ入れ直す", async () => {
    await insertSubcategory("sub-user", "backend", "利用者");
    await insertSubcategory("sub-model", "backend", "モデル");
    await offerTags(["Cloudflare", "Edge"]);
    const importId = await queue("Hono を比較した");
    await executeImport(
      immediateStep(),
      runner(
        scripted([
          splitBody("題", 0),
          extractBody("Hono", "comparison", ["oldname"], "Cloudflare"),
        ]).generator,
      ),
      importId,
    );
    const tech = await env.DB.prepare("SELECT id FROM techs WHERE id <> 'holder'").first<{ id: string }>();
    if (tech === null) {
      throw new Error("技術がありません");
    }
    const keep = aliasKey("Keep Me");
    if (keep === null) {
      throw new Error("別名キーが空です");
    }
    await env.DB.prepare(
      `INSERT INTO tech_aliases (alias_key, alias, tech_id, source)
       VALUES (?, 'Keep Me', ?, 'user')`,
    )
      .bind(keep, tech.id)
      .run();
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE techs
         SET category_id = 'backend', classified_by = 'user'
         WHERE id = ?`,
      ).bind(tech.id),
      env.DB.prepare("DELETE FROM tech_subcategories WHERE tech_id = ?").bind(tech.id),
      env.DB.prepare(
        `INSERT INTO tech_subcategories (tech_id, subcategory_id)
         VALUES (?, 'sub-user')`,
      ).bind(tech.id),
    ]);

    await executeImport(
      immediateStep(),
      runner(
        scripted([
          splitBody("題", 0),
          extractBody("Hono", "subject", ["newname"], "Edge"),
        ]).generator,
      ),
      importId,
    );

    const aliases = await env.DB.prepare(
      "SELECT alias_key, source FROM tech_aliases ORDER BY alias_key",
    ).all<{ alias_key: string; source: string }>();
    expect(aliases.results.map((row) => row.alias_key)).toEqual(["hono", "keepme", "newname"]);
    expect(aliases.results.find((row) => row.alias_key === "keepme")?.source).toBe("user");
    const tags = await env.DB.prepare(
      "SELECT g.name FROM tech_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.tech_id <> 'holder'",
    ).all();
    expect(tags.results).toEqual([{ name: "Edge" }]);
    const relation = await env.DB.prepare("SELECT relation FROM memo_techs").first<{
      relation: string;
    }>();
    expect(relation?.relation).toBe("comparison");
    const classified = await env.DB.prepare(
      `SELECT t.category_id, t.classified_by, ts.subcategory_id
       FROM techs t
       JOIN tech_subcategories ts ON ts.tech_id = t.id
       WHERE t.id = ?`,
    )
      .bind(tech.id)
      .first<{ category_id: string; classified_by: string; subcategory_id: string }>();
    expect(classified).toEqual({
      category_id: "backend",
      classified_by: "user",
      subcategory_id: "sub-user",
    });
  });

  it("同じ取り込みの後続抽出は、先に付いたモデル別名を消さない", async () => {
    await insertSubcategory("sub-hono", "backend", "Web フレームワーク");
    const importId = await queue("先に Hono.js\n後から Hono");
    const split = JSON.stringify({
      memos: [
        { title: "先", from: 1, to: 1, memoDate: "2026-10-10" },
        { title: "後", from: 2, to: 2, memoDate: "2026-10-10" },
      ],
      skippedCount: 0,
    });
    await executeImport(
      immediateStep(),
      runner(
        scripted([
          split,
          extractBody("Hono", "subject", ["honojs"], "Cloudflare"),
          extractBody("Hono", "comparison", ["honox"], "Cloudflare"),
        ]).generator,
      ),
      importId,
    );
    const aliases = await env.DB.prepare(
      "SELECT alias_key FROM tech_aliases ORDER BY alias_key",
    ).all<{ alias_key: string }>();
    expect(aliases.results.map((row) => row.alias_key)).toEqual([
      "hono",
      "honojs",
      "honox",
    ]);
  });

  it("Workflow を作れないときは原文を残して failed にする", async () => {
    const workflow: ImportWorkflowClient = {
      async get() {
        throw new Error("missing");
      },
      async create() {
        throw new Error("boom");
      },
    };
    const failed = await createImport({
      db: env.DB,
      workflow,
      maxChars: 50000,
      text: "失敗する原文",
      sourceLabel: null,
      now: NOW,
    });
    expect(failed.status).toBe(500);
    expect(failed.error?.message).toBe("Workflow を起動できませんでした");
    const row = await env.DB.prepare(
      "SELECT status, error, raw_text FROM imports",
    ).first<{ status: string; error: string; raw_text: string }>();
    expect(row).toEqual({
      status: "failed",
      error: "Workflow を起動できませんでした",
      raw_text: "失敗する原文",
    });
  });

  it("同じ原文の同時挿入は既存行を 200 で返す", async () => {
    const workflow = fakeWorkflow();
    const input = {
      db: env.DB,
      workflow,
      maxChars: 50000,
      text: "同時の原文",
      sourceLabel: null,
      now: NOW,
    };
    const [first, second] = await Promise.all([
      createImport(input),
      createImport(input),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 202]);
    expect(first.data?.id).toBe(second.data?.id);
    expect(workflow.created).toHaveLength(1);
  });

  it("URL だけのメモも重なる URL を似たメモにする", async () => {
    const firstBody = "https://example.com/shared\nhttps://example.com/a";
    const secondBody = "https://example.com/shared\nhttps://example.com/b";
    const first = await queue(firstBody);
    const second = await queue(secondBody);
    const split = JSON.stringify({
      memos: [{ title: "links", from: 1, to: 2, memoDate: null }],
      skippedCount: 0,
    });
    await executeImport(
      immediateStep(),
      runner(scripted([split, emptyExtract()]).generator),
      first,
    );
    await executeImport(
      immediateStep(),
      runner(scripted([split, emptyExtract()]).generator),
      second,
    );
    const similars = await env.DB.prepare(
      "SELECT memo_id FROM memo_similars",
    ).all();
    expect(similars.results).toHaveLength(2);
  });

  it("同じ原文は Workflow を起動せず、再処理の ID は回数を付ける", async () => {
    const workflow = fakeWorkflow();
    const created = await createImport({
      db: env.DB,
      workflow,
      maxChars: 50000,
      text: "同じ原文",
      sourceLabel: null,
      now: NOW,
    });
    expect(created.status).toBe(202);
    expect(workflow.created[0]?.id).toBe(created.data?.id);
    const again = await createImport({
      db: env.DB,
      workflow,
      maxChars: 50000,
      text: "同じ原文",
      sourceLabel: null,
      now: NOW,
    });
    expect(again.status).toBe(200);
    expect(workflow.created).toHaveLength(1);
    const empty = await createImport({
      db: env.DB,
      workflow,
      maxChars: 50000,
      text: "   ",
      sourceLabel: null,
      now: NOW,
    });
    expect(empty.status).toBe(400);
    expect(empty.error?.code).toBe("empty");
    const huge = await createImport({
      db: env.DB,
      workflow,
      maxChars: 50000,
      text: "a".repeat(50001),
      sourceLabel: null,
      now: NOW,
    });
    expect(huge.error?.code).toBe("too_long");

    const importId = created.data?.id;
    if (importId === undefined) {
      throw new Error("取り込み ID がありません");
    }
    const blocked = await reprocessImport({
      db: env.DB,
      workflow,
      id: importId,
      now: NOW,
    });
    expect(blocked.status).toBe(409);
    expect(blocked.error?.code).toBe("in_progress");
    await updateImport(env.DB, importId, {
      status: "done",
      error: null,
      now: NOW,
    });
    const reprocessed = await reprocessImport({
      db: env.DB,
      workflow,
      id: importId,
      now: NOW,
    });
    expect(reprocessed.status).toBe(202);
    expect(reprocessed.data?.status).toBe("queued");
    expect(reprocessed.data?.error).toBeNull();
    expect(workflow.created[1]?.id).toBe(`${importId}-1`);
    expect(await nextWorkflowId(workflow, importId)).toBe(`${importId}-2`);
  });

  it("再処理は、待ちに戻してから Workflow を起動し、同時に頼んでも 1 つだけ動く", async () => {
    const importId = await failedImport("前の失敗");
    const seen: (string | undefined)[] = [];
    const workflow = fakeWorkflow();
    const create = workflow.create;
    workflow.create = async (options) => {
      seen.push((await findImportById(env.DB, importId))?.status);
      return create(options);
    };
    const reprocess = () => reprocessImport({ db: env.DB, workflow, id: importId, now: NOW });

    const results = await Promise.all([reprocess(), reprocess()]);
    expect(results.map((result) => result.status).sort()).toEqual([202, 409]);
    expect(seen).toEqual(["queued"]);
  });

  it("再処理の Workflow を起動できなければ、前の結果に戻して知らせ、また頼める", async () => {
    const importId = await failedImport("前の失敗");
    const workflow = fakeWorkflow();
    const refused = await reprocessImport({
      db: env.DB,
      workflow: {
        ...workflow,
        async create() {
          throw new Error("起動できない");
        },
      },
      id: importId,
      now: NOW,
    });
    expect(refused).toMatchObject({ status: 500, error: { code: "workflow" } });
    expect(await findImportById(env.DB, importId)).toMatchObject({ status: "failed", error: "前の失敗" });
    expect((await reprocessImport({ db: env.DB, workflow, id: importId, now: NOW })).status).toBe(202);
  });

  it("起動の返事だけが失われた再処理は、進んだ結果を前の失敗で上書きしない", async () => {
    const importId = await failedImport("前の失敗");
    await reprocessImport({
      db: env.DB,
      workflow: {
        ...fakeWorkflow(),
        async create() {
          await env.DB.prepare("UPDATE imports SET status = 'done' WHERE id = ?").bind(importId).run();
          throw new Error("返事が無い");
        },
      },
      id: importId,
      now: NOW,
    });
    expect(await findImportById(env.DB, importId)).toMatchObject({ status: "done", error: null });
  });

  it("同じ本文が 2 つのメモに分かれても、1 件として数え、技術を読み取るのも 1 度だけにする", async () => {
    const importId = await queue("Hono がよい\nHono がよい");
    const split = JSON.stringify({
      memos: [1, 2].map((line) => ({ title: "題", from: line, to: line, memoDate: null })),
      skippedCount: 0,
    });
    const script = scripted([split, emptyExtract()]);
    await executeImport(immediateStep(), runner(script.generator), importId);
    expect(await findImportById(env.DB, importId)).toMatchObject({ status: "done", memoCount: 1 });
    expect(script.requests).toHaveLength(2);
  });

  it("前の分け方のメモが残る失敗は、分け直しても 1 度だけで、次のやり直しではメモが増えない", async () => {
    const importId = await queue("Hono がよい\nVite も見た");
    const split = (...ranges: [number, number][]) =>
      JSON.stringify({
        memos: ranges.map(([from, to]) => ({ title: "題", from, to, memoDate: null })),
        skippedCount: 0,
      });
    const count = async () =>
      (await env.DB.prepare("SELECT COUNT(*) AS n FROM memos WHERE import_id = ?").bind(importId).first<{ n: number }>())?.n;
    await executeImport(immediateStep(), runner(scripted([split([1, 2])]).generator), importId);
    // 件数を書く前の版で失敗した取り込み。
    await env.DB.prepare("UPDATE imports SET memo_count = 0 WHERE id = ?").bind(importId).run();

    await executeImport(immediateStep(), runner(scripted([split([1, 1], [2, 2])]).generator), importId, true);
    expect(await count()).toBe(3);
    const last = scripted([emptyExtract(), emptyExtract(), emptyExtract()]);
    await executeImport(immediateStep(), runner(last.generator), importId, true);
    expect(await count()).toBe(3);
    expect(await findImportById(env.DB, importId)).toMatchObject({ status: "done", memoCount: 3 });
  });

  it("メモの保存後に失敗した取り込みの再処理は、保存したメモから続け、分け直さない", async () => {
    const importId = await queue("Hono がよい\nVite も見た\n今日は晴れ\nHono がよい");
    const split = JSON.stringify({
      memos: [
        { title: "一つ目", from: 1, to: 1, memoDate: null },
        { title: "二つ目", from: 2, to: 2, memoDate: null },
        { title: "一つ目と同じ本文", from: 4, to: 4, memoDate: null },
      ],
      skippedCount: 1,
    });
    await executeImport(immediateStep(), runner(scripted([split]).generator), importId);
    expect((await findImportById(env.DB, importId))?.status).toBe("failed");

    const workflow = fakeWorkflow();
    await reprocessImport({ db: env.DB, workflow, id: importId, now: NOW });
    const params = workflow.created[0]?.params;
    const extractions = scripted([extractBody("Hono", "subject", [], "Yusuke"), extractBody("Vite", "subject", [], "Evan")]);
    await executeImport(immediateStep(), runner(extractions.generator), importId, params?.resume);

    expect(await findImportById(env.DB, importId)).toMatchObject({ status: "done", memoCount: 2, skippedCount: 1 });
    const attached = await env.DB.prepare(
      `SELECT m.title, t.name FROM memos m
       LEFT JOIN memo_techs mt ON mt.memo_id = m.id LEFT JOIN techs t ON t.id = mt.tech_id ORDER BY m.title`,
    ).all();
    expect(attached.results).toEqual([
      { title: "一つ目", name: "Hono" },
      { title: "二つ目", name: "Vite" },
    ]);
  });

  it("メモが揃っていない失敗と、完了した取り込みの再処理は、原文から分け直す", async () => {
    const importId = await queue("Hono がよい");
    await executeImport(immediateStep(), runner(scripted([]).generator), importId);
    const retried = scripted([splitBody("題", 0), emptyExtract()]);
    await executeImport(immediateStep(), runner(retried.generator), importId, true);
    expect(await findImportById(env.DB, importId)).toMatchObject({ status: "done", memoCount: 1 });

    const workflow = fakeWorkflow();
    await reprocessImport({ db: env.DB, workflow, id: importId, now: NOW });
    expect(workflow.created[0]?.params).toEqual({ importId, resume: false });
  });

  it("Hono から Cloudflare Workers へ runs_on を書き、逆の組は足さない", async () => {
    await insertSubcategory("sub-hono", "backend", "Web フレームワーク");
    await insertSubcategory("sub-workers", "backend", "ランタイム");
    const importId = await queue("Hono は Cloudflare Workers で動く");
    const script = scripted([
      splitBody("題", 0),
      JSON.stringify({
        techs: [
          {
            name: "Hono",
            relation: "subject",
            aliases: ["honojs"],
            tags: ["Cloudflare"],
          },
          {
            name: "Cloudflare Workers",
            relation: "comparison",
            aliases: [],
            tags: [],
          },
        ],
      }),
      JSON.stringify({
        pairs: [
          { fromName: "honojs", toName: "Cloudflare Workers" },
          { fromName: "Cloudflare Workers", toName: "Hono" },
        ],
      }),
    ]);
    await executeImport(
      immediateStep(),
      runner(script.generator, unclassifiedClassifier(), {
        async judge(input) {
          if (input.from.name === "Hono" && input.to.name === "Cloudflare Workers") {
            return "runs_on";
          }
          return "none";
        },
      }),
      importId,
    );
    const relation = await env.DB.prepare(
      `SELECT f.name AS from_name, t.name AS to_name, r.kind
       FROM tech_relations r
       JOIN techs f ON f.id = r.from_tech_id
       JOIN techs t ON t.id = r.to_tech_id`,
    ).all<{ from_name: string; to_name: string; kind: string }>();
    expect(relation.results).toEqual([
      { from_name: "Hono", to_name: "Cloudflare Workers", kind: "runs_on" },
    ]);
    expect(script.requests.map((request) => request.model)).toEqual([
      "test-model-heavy",
      "test-model-light",
      "test-model-light",
    ]);
  });

  it("長い原文は区切りごとのステップで分け、件数を合わせる", async () => {
    const importId = await queue(`${"あ".repeat(250)}\n`.repeat(9).trim());
    const script = scripted([
      splitBody("題", 1, 7),
      splitBody("題", 2, 1),
      emptyExtract(),
      emptyExtract(),
    ]);
    const step = immediateStep();
    await executeImport(step, runner(script.generator), importId);
    expect(step.names.filter((name) => name.startsWith("split:"))).toEqual([
      "split:0",
      "split:1757",
    ]);
    const stored = await findImportById(env.DB, importId);
    expect(stored?.status).toBe("done");
    expect(stored?.skippedCount).toBe(1);
    expect(stored?.memoCount).toBe(2);
  });
});

function runner(
  generator: StructuredGenerator,
  classifier: Classifier = unclassifiedClassifier(),
  relationJudge: RelationJudge = {
    async judge() {
      return "none";
    },
  },
): ImportRunner {
  return {
    db: env.DB,
    generator,
    modelLight: "test-model-light",
    modelHeavy: "test-model-heavy",
    now: NOW,
    classifier,
    relationJudge,
  };
}

function unclassifiedClassifier(): Classifier {
  return {
    version: CLEF_CLASSIFY_VERSION,
    async classify() {
      return { categoryId: null, subcategories: [], confidence: 0 };
    },
  };
}

function choiceDecider(subcategory: string): ClefDecider {
  return {
    async decide() {
      return {
        answers: {
          subcategory: {
            type: "choice",
            choice: subcategory,
            probabilities: { [subcategory]: 1 },
            confidence: 0.8,
          },
        },
      };
    },
  };
}

function immediateStep(): ImportStepRunner & {
  configs: (typeof IMPORT_STEP_RETRY)[];
  names: string[];
} {
  const configs: (typeof IMPORT_STEP_RETRY)[] = [];
  const names: string[] = [];
  return {
    configs,
    names,
    async do(name, config, callback) {
      names.push(name);
      configs.push(config);
      return callback();
    },
  };
}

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
          throw new InvalidModelOutput("モックの応答が足りません");
        }
        return response;
      },
    },
  };
}

function splitBody(title: string, skippedCount: number, to = 1): string {
  return JSON.stringify({
    memos: [{ title, from: 1, to, memoDate: "2026-10-10" }],
    skippedCount,
  });
}

/** AI が選べるタグ。技術に付いているものだけが一覧に入るので、置き場の技術に付ける。 */
async function offerTags(names: readonly string[]): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO techs (id, name, name_key, created_at, updated_at) VALUES ('holder', '置き場', '置き場', ?, ?)",
  )
    .bind(NOW, NOW)
    .run();
  for (const name of names) {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tags (id, name, kind, name_key) VALUES (?, ?, 'vendor', ?)").bind(
        name,
        name,
        name.toLowerCase(),
      ),
      env.DB.prepare("INSERT INTO tech_tags (tech_id, tag_id, source) VALUES ('holder', ?, 'user')").bind(name),
    ]);
  }
}

async function tagsOf(techName: string): Promise<string[]> {
  const found = await env.DB.prepare(
    `SELECT g.name FROM tech_tags tt JOIN tags g ON g.id = tt.tag_id
     JOIN techs t ON t.id = tt.tech_id WHERE t.name = ? ORDER BY g.name`,
  )
    .bind(techName)
    .all<{ name: string }>();
  return found.results.map((row) => row.name);
}

function extractBody(
  name: string,
  relation: "subject" | "comparison" | "mention",
  aliases: string[],
  vendor: string,
): string {
  return JSON.stringify({
    techs: [
      {
        name,
        relation,
        aliases,
        tags: [vendor],
      },
    ],
  });
}

function emptyExtract(): string {
  return JSON.stringify({ techs: [] });
}

async function queue(text: string): Promise<string> {
  const id = crypto.randomUUID();
  await insertQueuedImport(env.DB, {
    id,
    rawText: text,
    rawHash: crypto.randomUUID(),
    sourceLabel: null,
    now: NOW,
  });
  return id;
}

async function failedImport(error: string): Promise<string> {
  const id = await queue("本文");
  await updateImport(env.DB, id, { status: "failed", error, now: NOW });
  return id;
}

async function classifyByUser(techName: string, subcategoryId: string): Promise<void> {
  const tech = await env.DB.prepare("SELECT id FROM techs WHERE name = ?").bind(techName).first<{ id: string }>();
  await patchTech(env.DB, tech?.id ?? "", { categoryId: "backend", subcategoryIds: [subcategoryId] }, NOW);
}

async function classificationOf(techName: string): Promise<unknown[]> {
  const found = await env.DB.prepare(
    `SELECT t.classified_by, ts.subcategory_id FROM techs t
     LEFT JOIN tech_subcategories ts ON ts.tech_id = t.id WHERE t.name = ?`,
  )
    .bind(techName)
    .all();
  return found.results;
}

async function insertSubcategory(
  id: string,
  categoryId: string,
  name: string,
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO subcategories (
       id, category_id, name, sort_order, created_by, reviewed, created_at
     ) VALUES (?, ?, ?, 1, 'user', 1, ?)`,
  )
    .bind(id, categoryId, name, NOW)
    .run();
}

function fakeWorkflow(): ImportWorkflowClient & {
  created: { id?: string; params?: ImportWorkflowParams }[];
} {
  const ids = new Set<string>();
  const created: { id?: string; params?: ImportWorkflowParams }[] = [];
  return {
    created,
    async get(id: string): Promise<unknown> {
      if (!ids.has(id)) {
        throw new Error("missing");
      }
      return { id };
    },
    async create(options): Promise<unknown> {
      if (options.id === undefined || ids.has(options.id)) {
        throw new Error("create");
      }
      ids.add(options.id);
      created.push(options);
      return { id: options.id };
    },
  };
}
