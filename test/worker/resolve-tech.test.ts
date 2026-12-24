import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { ClefDecider } from "../../src/worker/ai/clef";
import { nearTechMatcher } from "../../src/worker/ai/clef-name-match";
import { applyExtractions, type ImportRunner } from "../../src/worker/workflows/import-steps";
import {
  chooseNearTechId,
  listAliasRows,
} from "../../src/worker/ingest/name-candidates";
import {
  planTechResolution,
  resolveExtractedTech,
  type ResolveExtractedTechResult,
} from "../../src/worker/ingest/resolve-tech";

const NOW = "2026-10-10T00:00:00.000Z";

describe("別名の照合と新機能の解決", () => {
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
      env.DB.prepare("DELETE FROM imports"),
    ]);
  });

  it("当たらない名前は未評価の技術にし、正式名のキーも別名に入れる", async () => {
    const memoId = await insertMemo();
    const result = await resolveExtractedTech(env.DB, {
      memoId,
      name: "Hono",
      aliases: ["", "-", "Hono"],
      relation: "subject",
      now: NOW,
    });

    expect(result.kind).toBe("attached");
    if (result.kind !== "attached") {
      return;
    }
    expect(result.created).toBe(true);
    expect(result.relation).toBe("subject");
    expect(result.discarded).toEqual(["", "-"]);

    const tech = await env.DB.prepare(
      `SELECT id, name, name_key, category_id, status, status_by
       FROM techs
       WHERE id = ?`,
    )
      .bind(result.techId)
      .first<{
        id: string;
        name: string;
        name_key: string;
        category_id: string | null;
        status: string;
        status_by: string;
      }>();
    expect(tech).toEqual({
      id: result.techId,
      name: "Hono",
      name_key: "hono",
      category_id: null,
      status: "unrated",
      status_by: "model",
    });

    const aliases = await env.DB.prepare(
      `SELECT alias_key, alias, source
       FROM tech_aliases
       WHERE tech_id = ?
       ORDER BY alias_key`,
    )
      .bind(result.techId)
      .all<{ alias_key: string; alias: string; source: string }>();
    expect(aliases.results).toEqual([
      { alias_key: "hono", alias: "Hono", source: "model" },
    ]);

    const link = await env.DB.prepare(
      "SELECT relation FROM memo_techs WHERE memo_id = ? AND tech_id = ?",
    )
      .bind(memoId, result.techId)
      .first<{ relation: string }>();
    expect(link).toEqual({ relation: "subject" });
  });

  it("正規化して同じ正式名は 1 行にする", async () => {
    const firstMemo = await insertMemo();
    const first = await resolveExtractedTech(env.DB, {
      memoId: firstMemo,
      name: "Cloudflare Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    const secondMemo = await insertMemo();
    const second = await resolveExtractedTech(env.DB, {
      memoId: secondMemo,
      name: "Cloudflare-Workers",
      aliases: [],
      relation: "comparison",
      now: NOW,
    });

    expect(first.kind).toBe("attached");
    expect(second.kind).toBe("attached");
    if (first.kind !== "attached" || second.kind !== "attached") {
      return;
    }
    expect(second.techId).toBe(first.techId);
    expect(second.created).toBe(false);
    expect(await techCount()).toBe(1);

    const kept = await env.DB.prepare(
      "SELECT name, relation FROM techs JOIN memo_techs ON memo_techs.tech_id = techs.id WHERE memo_techs.memo_id = ?",
    )
      .bind(secondMemo)
      .first<{ name: string; relation: string }>();
    expect(kept).toEqual({ name: "Cloudflare Workers", relation: "comparison" });
  });

  it("空白を除いただけでは Workers と Cloudflare Workers を同一にしない", async () => {
    const workers = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    const cloudflare = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Cloudflare Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    expect(workers.kind).toBe("attached");
    expect(cloudflare.kind).toBe("attached");
    if (workers.kind !== "attached" || cloudflare.kind !== "attached") {
      return;
    }
    expect(workers.techId).not.toBe(cloudflare.techId);
    expect(await techCount()).toBe(2);
  });

  it("別名キーの完全一致は Clef を呼ばず batch のまま結ぶ", async () => {
    const first = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Cloudflare Workers",
      aliases: ["Workers"],
      relation: "subject",
      now: NOW,
    });
    let calls = 0;
    const nearTechId = await chooseNearTechId(env.DB, {
      name: "Workers",
      aliases: [],
      context: "",
      rows: await listAliasRows(env.DB),
      match: async () => {
        calls += 1;
        return { kind: "new" };
      },
    });
    const second = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
      nearTechId,
    });
    expect(calls).toBe(0);
    expect(attachedId(second)).toBe(attachedId(first));
    expect(second.kind === "attached" && second.created).toBe(false);
  });

  it("完全一致しない近い呼び方は Clef の既存技術へ batch で別名を足す", async () => {
    const existing = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Cloudflare Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    const techId = attachedId(existing);
    let calls = 0;
    const decider: ClefDecider = {
      async decide(input) {
        calls += 1;
        expect(input.questions.tech?.criteria[techId]).toContain("Cloudflare Workers");
        expect(input.questions.tech?.criteria.new).toBe("どれとも違う新しい技術");
        return {
          answers: {
            tech: {
              type: "choice",
              choice: techId,
              probabilities: { [techId]: 0.9, new: 0.1 },
              confidence: 0.9,
            },
          },
        };
      },
    };
    const rows = await listAliasRows(env.DB);
    const nearTechId = await chooseNearTechId(env.DB, {
      name: "Workers",
      aliases: [],
      context: "実行環境",
      rows,
      match: nearTechMatcher(decider),
    });
    const matched = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
      nearTechId,
    });
    expect(calls).toBe(1);
    expect(nearTechId).toBe(techId);
    expect(attachedId(matched)).toBe(techId);
    expect(matched.kind === "attached" && matched.near).toBe(true);
    expect(matched.kind === "attached" && matched.created).toBe(false);
    expect(await techCount()).toBe(1);
    const aliases = await env.DB.prepare(
      "SELECT alias_key FROM tech_aliases ORDER BY alias_key",
    ).all<{ alias_key: string }>();
    expect(aliases.results.map((row) => row.alias_key)).toEqual([
      "cloudflareworkers",
      "workers",
    ]);
  });

  it("近い候補が無い呼び方は Clef を呼ばず新しい技術にする", async () => {
    await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Cloudflare Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    let calls = 0;
    const decider: ClefDecider = {
      async decide() {
        calls += 1;
        return {
          answers: {
            tech: {
              type: "choice",
              choice: "new",
              probabilities: { new: 1 },
              confidence: 0.2,
            },
          },
        };
      },
    };
    const nearTechId = await chooseNearTechId(env.DB, {
      name: "Hono",
      aliases: [],
      context: "",
      rows: await listAliasRows(env.DB),
      match: nearTechMatcher(decider),
    });
    const created = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Hono",
      aliases: [],
      relation: "subject",
      now: NOW,
      nearTechId,
    });
    expect(calls).toBe(0);
    expect(nearTechId).toBeUndefined();
    expect(created.kind === "attached" && created.created).toBe(true);
    expect(created.kind === "attached" && created.near).toBe(false);
    expect(await techCount()).toBe(2);
  });

  it("近い一致で足した別名は、既存のモデル別名とモデルタグを消さない", async () => {
    const existing = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Cloudflare Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    const techId = attachedId(existing);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO tech_aliases (alias_key, alias, tech_id, source)
         VALUES ('cfworkers', 'cfworkers', ?, 'model')`,
      ).bind(techId),
      env.DB.prepare(
        `INSERT INTO tags (id, name, kind) VALUES ('tag-edge', 'Edge', 'vendor')`,
      ),
      env.DB.prepare(
        `INSERT INTO tech_tags (tech_id, tag_id, source) VALUES (?, 'tag-edge', 'model')`,
      ).bind(techId),
    ]);
    const memoId = await insertMemo("Workers を見た");
    await applyExtractions(annotationRunner(techId), [
      {
        memo: {
          id: memoId,
          title: "Workers",
          body: "Workers を見た",
          urls: [],
        },
        extracted: {
          techs: [
            {
              name: "Workers",
              aliases: [],
              relation: "subject",
              tags: [{ name: "新しいタグ", kind: "topic" }],
            },
          ],
        },
      },
    ]);
    const aliases = await env.DB.prepare(
      "SELECT alias_key FROM tech_aliases WHERE tech_id = ? ORDER BY alias_key",
    )
      .bind(techId)
      .all<{ alias_key: string }>();
    expect(aliases.results.map((row) => row.alias_key)).toEqual([
      "cfworkers",
      "cloudflareworkers",
      "workers",
    ]);
    const tags = await env.DB.prepare(
      "SELECT tag_id FROM tech_tags WHERE tech_id = ?",
    )
      .bind(techId)
      .all<{ tag_id: string }>();
    expect(tags.results.map((row) => row.tag_id)).toEqual(["tag-edge"]);
    await applyExtractions(annotationRunner(techId), [
      {
        memo: {
          id: memoId,
          title: "Workers",
          body: "Workers を見た",
          urls: [],
        },
        extracted: {
          techs: [
            {
              name: "Workers",
              aliases: [],
              relation: "subject",
              tags: [],
            },
          ],
        },
      },
    ]);
    const afterRetry = await env.DB.prepare(
      "SELECT alias_key FROM tech_aliases WHERE tech_id = ? ORDER BY alias_key",
    )
      .bind(techId)
      .all<{ alias_key: string }>();
    expect(afterRetry.results.map((row) => row.alias_key)).toEqual([
      "cfworkers",
      "cloudflareworkers",
      "workers",
    ]);
  });

  it("同じ取り込みで作った正式名に、続く短い呼び方を近い一致で足す", async () => {
    const firstMemo = await insertMemo("Cloudflare Workers");
    const secondMemo = await insertMemo("Workers");
    const decider: ClefDecider = {
      async decide(input) {
        const picked = Object.keys(input.questions.tech?.criteria ?? {}).find(
          (id) => id !== "new",
        );
        return {
          answers: {
            tech: {
              type: "choice",
              choice: picked ?? "new",
              probabilities: { [picked ?? "new"]: 1 },
              confidence: 0.8,
            },
          },
        };
      },
    };
    await applyExtractions(
      {
        ...annotationRunner("unused"),
        matchNear: nearTechMatcher(decider),
      },
      [
        {
          memo: {
            id: firstMemo,
            title: "正式名",
            body: "Cloudflare Workers",
            urls: [],
          },
          extracted: {
            techs: [
              {
                name: "Cloudflare Workers",
                aliases: [],
                relation: "subject",
                tags: [],
              },
            ],
          },
        },
        {
          memo: {
            id: secondMemo,
            title: "短い呼び方",
            body: "Workers",
            urls: [],
          },
          extracted: {
            techs: [
              {
                name: "Workers",
                aliases: [],
                relation: "subject",
                tags: [],
              },
            ],
          },
        },
      ],
    );
    expect(await techCount()).toBe(1);
    const aliases = await env.DB.prepare(
      "SELECT alias_key FROM tech_aliases ORDER BY alias_key",
    ).all<{ alias_key: string }>();
    expect(aliases.results.map((row) => row.alias_key)).toEqual([
      "cloudflareworkers",
      "workers",
    ]);
  });

  it("別名キーが当たった呼び方は既存の技術に結ぶ", async () => {
    const first = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Cloudflare Workers",
      aliases: ["Workers"],
      relation: "subject",
      now: NOW,
    });
    const secondMemo = await insertMemo();
    const second = await resolveExtractedTech(env.DB, {
      memoId: secondMemo,
      name: "Workers",
      aliases: [],
      relation: "subject",
      now: NOW,
    });

    expect(attachedId(first)).toBe(attachedId(second));
    expect(second.kind === "attached" && second.created).toBe(false);
    expect(await techCount()).toBe(1);

    const aliases = await env.DB.prepare(
      "SELECT alias_key FROM tech_aliases ORDER BY alias_key",
    ).all<{ alias_key: string }>();
    expect(aliases.results.map((row) => row.alias_key)).toEqual([
      "cloudflareworkers",
      "workers",
    ]);
    const link = await env.DB.prepare(
      "SELECT tech_id FROM memo_techs WHERE memo_id = ?",
    )
      .bind(secondMemo)
      .first<{ tech_id: string }>();
    expect(link?.tech_id).toBe(attachedId(first));
  });

  it("新機能は親の名前で照合し、そのメモを親の関連メモにする", async () => {
    const parent = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo("親のメモ"),
      name: "Cloudflare Workers",
      aliases: ["Workers"],
      relation: "subject",
      now: NOW,
    });
    const featureMemo = await insertMemo("Worker Previews のメモ");
    const feature = await resolveExtractedTech(env.DB, {
      memoId: featureMemo,
      name: "Cloudflare Workers",
      aliases: ["Workers"],
      relation: "subject",
      now: NOW,
    });

    expect(feature.kind).toBe("attached");
    if (feature.kind !== "attached" || parent.kind !== "attached") {
      throw new Error("親技術に結び付けられませんでした");
    }
    expect(feature.created).toBe(false);
    expect(feature.techId).toBe(parent.techId);
    expect(await techCount()).toBe(1);

    const names = await env.DB.prepare("SELECT name FROM techs").all<{
      name: string;
    }>();
    expect(names.results.map((row) => row.name)).toEqual(["Cloudflare Workers"]);
    const featureKey = await env.DB.prepare(
      "SELECT id FROM techs WHERE name_key = 'workerpreviews'",
    ).first<{ id: string }>();
    expect(featureKey).toBeNull();

    const link = await env.DB.prepare(
      "SELECT tech_id, relation FROM memo_techs WHERE memo_id = ?",
    )
      .bind(featureMemo)
      .first<{ tech_id: string; relation: string }>();
    expect(link).toEqual({ tech_id: parent.techId, relation: "subject" });
  });

  it("すでに関係があれば、その関係を残す", async () => {
    const memoId = await insertMemo();
    const first = await resolveExtractedTech(env.DB, {
      memoId,
      name: "Hono",
      aliases: [],
      relation: "comparison",
      now: NOW,
    });
    const second = await resolveExtractedTech(env.DB, {
      memoId,
      name: "hono",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    expect(attachedId(second)).toBe(attachedId(first));
    if (second.kind !== "attached") {
      return;
    }
    expect(second.relation).toBe("comparison");
    const links = await env.DB.prepare(
      "SELECT relation FROM memo_techs WHERE memo_id = ?",
    )
      .bind(memoId)
      .all<{ relation: string }>();
    expect(links.results).toEqual([{ relation: "comparison" }]);
  });

  it("言及は技術にせず、メモ側に残す", async () => {
    const memoId = await insertMemo();
    const result = await resolveExtractedTech(env.DB, {
      memoId,
      name: "Laya",
      aliases: ["Something"],
      relation: "mention",
      now: NOW,
    });
    expect(result).toEqual({
      kind: "mention",
      name: "Laya",
      discarded: [],
    });
    expect(await techCount()).toBe(0);
    const mention = await env.DB.prepare(
      "SELECT name FROM memo_mentions WHERE memo_id = ?",
    )
      .bind(memoId)
      .first<{ name: string }>();
    expect(mention).toEqual({ name: "Laya" });
  });

  it("空になった名前は捨て、技術を作らない", async () => {
    const memoId = await insertMemo();
    const result = await resolveExtractedTech(env.DB, {
      memoId,
      name: " - ",
      aliases: ["Hono"],
      relation: "subject",
      now: NOW,
    });
    expect(result).toEqual({ kind: "discarded", discarded: [" - "] });
    expect(await techCount()).toBe(0);
    const links = await env.DB.prepare(
      "SELECT tech_id FROM memo_techs WHERE memo_id = ?",
    )
      .bind(memoId)
      .all();
    expect(links.results).toEqual([]);
  });

  it("利用者の別名はモデルの照合で上書きしない", async () => {
    const created = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Cloudflare Workers",
      aliases: ["Workers"],
      relation: "subject",
      now: NOW,
    });
    await env.DB.prepare(
      `UPDATE tech_aliases
       SET alias = 'WORKERS', source = 'user'
       WHERE alias_key = 'workers'`,
    ).run();

    const again = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Workers",
      aliases: ["Cloudflare Workers"],
      relation: "subject",
      now: NOW,
    });
    expect(attachedId(again)).toBe(attachedId(created));
    const alias = await env.DB.prepare(
      "SELECT alias, source, tech_id FROM tech_aliases WHERE alias_key = 'workers'",
    ).first<{ alias: string; source: string; tech_id: string }>();
    expect(alias).toEqual({
      alias: "WORKERS",
      source: "user",
      tech_id: attachedId(created),
    });
  });

  it("別名が別々の技術に当たるときは、技術も関係も書かない", async () => {
    const alpha = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Alpha",
      aliases: [],
      relation: "subject",
      now: NOW,
    });
    const beta = await resolveExtractedTech(env.DB, {
      memoId: await insertMemo(),
      name: "Beta",
      aliases: ["Shared"],
      relation: "subject",
      now: NOW,
    });
    const memoId = await insertMemo();
    const resolved = await resolveExtractedTech(env.DB, {
      memoId,
      name: "Alpha",
      aliases: ["Shared"],
      relation: "subject",
      now: NOW,
    });

    expect(resolved).toEqual({
      kind: "conflict",
      techIds: [attachedId(alpha), attachedId(beta)],
      discarded: [],
    });
    expect(await techCount()).toBe(2);
    const shared = await env.DB.prepare(
      "SELECT tech_id FROM tech_aliases WHERE alias_key = 'shared'",
    ).first<{ tech_id: string }>();
    expect(shared?.tech_id).toBe(attachedId(beta));
    const link = await env.DB.prepare(
      "SELECT tech_id FROM memo_techs WHERE memo_id = ?",
    )
      .bind(memoId)
      .first<{ tech_id: string }>();
    expect(link).toBeNull();
  });

  it("同時に未知の別名を解決しても、メモを別名の持ち主以外へ結ばない", async () => {
    const alphaMemo = await insertMemo("Alpha のメモ");
    const betaMemo = await insertMemo("Beta のメモ");
    const db = stallAliasReads(env.DB, 2);
    const [alpha, beta] = await Promise.all([
      resolveExtractedTech(db, {
        memoId: alphaMemo,
        name: "Alpha",
        aliases: ["Shared"],
        relation: "subject",
        now: NOW,
      }),
      resolveExtractedTech(db, {
        memoId: betaMemo,
        name: "Beta",
        aliases: ["Shared"],
        relation: "subject",
        now: NOW,
      }),
    ]);

    expect(alpha.kind).toBe("attached");
    expect(beta.kind).toBe("attached");
    if (alpha.kind !== "attached" || beta.kind !== "attached") {
      return;
    }
    expect(beta.techId).toBe(alpha.techId);
    expect([alpha.created, beta.created].filter(Boolean)).toHaveLength(1);
    expect(await techCount()).toBe(1);
    await expectAliasesOwnedBy(alpha.techId, ["alpha", "beta", "shared"]);
    expect(await linkedTechId(alphaMemo)).toBe(alpha.techId);
    expect(await linkedTechId(betaMemo)).toBe(alpha.techId);
  });

  it("同時に同じ正式名を解決しても、1 つの技術に揃える", async () => {
    const firstMemo = await insertMemo("先のメモ");
    const secondMemo = await insertMemo("後のメモ");
    const db = stallAliasReads(env.DB, 2);
    const [first, second] = await Promise.all([
      resolveExtractedTech(db, {
        memoId: firstMemo,
        name: "Cloudflare Workers",
        aliases: [],
        relation: "subject",
        now: NOW,
      }),
      resolveExtractedTech(db, {
        memoId: secondMemo,
        name: "Cloudflare-Workers",
        aliases: [],
        relation: "comparison",
        now: NOW,
      }),
    ]);

    expect(first.kind).toBe("attached");
    expect(second.kind).toBe("attached");
    if (first.kind !== "attached" || second.kind !== "attached") {
      return;
    }
    expect(second.techId).toBe(first.techId);
    expect([first.created, second.created].filter(Boolean)).toHaveLength(1);
    expect(await techCount()).toBe(1);
    await expectAliasesOwnedBy(first.techId, ["cloudflareworkers"]);
    expect(await linkedTechId(firstMemo)).toBe(first.techId);
    expect(await linkedTechId(secondMemo)).toBe(first.techId);
    const relations = await env.DB.prepare(
      "SELECT memo_id, relation FROM memo_techs",
    ).all<{ memo_id: string; relation: string }>();
    expect(relations.results).toEqual(
      expect.arrayContaining([
        { memo_id: firstMemo, relation: "subject" },
        { memo_id: secondMemo, relation: "comparison" },
      ]),
    );
  });

  it("メモが無い失敗では技術も別名も残さない", async () => {
    await expect(
      resolveExtractedTech(env.DB, {
        memoId: crypto.randomUUID(),
        name: "Hono",
        aliases: ["HonoJS"],
        relation: "subject",
        now: NOW,
      }),
    ).rejects.toThrow();

    expect(await techCount()).toBe(0);
    const aliases = await env.DB.prepare(
      "SELECT alias_key FROM tech_aliases",
    ).all();
    expect(aliases.results).toEqual([]);
    const links = await env.DB.prepare("SELECT tech_id FROM memo_techs").all();
    expect(links.results).toEqual([]);
  });
});

describe("照合の決定", () => {
  it("当たった技術が一つなら、未登録の別名だけを足す", () => {
    expect(
      planTechResolution(
        [
          { key: "workers", label: "Workers" },
          { key: "cloudflareworkers", label: "Cloudflare Workers" },
        ],
        new Map([["cloudflareworkers", "tech-1"]]),
      ),
    ).toEqual({
      kind: "attach",
      techId: "tech-1",
      aliasesToInsert: [{ key: "workers", label: "Workers" }],
    });
  });

  it("当たった技術が複数なら衝突にし、先に当たった側へ別名を足さない", () => {
    expect(
      planTechResolution(
        [
          { key: "alpha", label: "Alpha" },
          { key: "shared", label: "Shared" },
        ],
        new Map([
          ["alpha", "tech-a"],
          ["shared", "tech-b"],
        ]),
      ),
    ).toEqual({ kind: "conflict", techIds: ["tech-a", "tech-b"] });
  });
});

async function insertMemo(body = "本文"): Promise<string> {
  const importId = crypto.randomUUID();
  const memoId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO imports (id, raw_text, raw_hash, status, created_at, updated_at)
       VALUES (?, ?, ?, 'queued', ?, ?)`,
    ).bind(importId, body, crypto.randomUUID(), NOW, NOW),
    env.DB.prepare(
      `INSERT INTO memos (id, import_id, title, body, created_at)
       VALUES (?, ?, 'タイトル', ?, ?)`,
    ).bind(memoId, importId, body, NOW),
  ]);
  return memoId;
}

async function techCount(): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM techs").first<{
    n: number;
  }>();
  if (row === null) {
    throw new Error("技術の件数を読めませんでした");
  }
  return row.n;
}

function annotationRunner(techId: string): ImportRunner {
  return {
    db: env.DB,
    generator: {
      async generate() {
        throw new Error("呼ばない");
      },
    },
    splitGenerator: {
      async generate() {
        throw new Error("呼ばない");
      },
    },
    modelLight: "test-model-light",
    modelHeavy: "test-model-heavy",
    now: NOW,
    classifier: {
      version: "clef-flash.v1",
      async classify() {
        return { categoryId: null, subcategories: [], confidence: 0 };
      },
    },
    relationJudge: {
      async judge() {
        return "none";
      },
    },
    matchNear: async () => ({ kind: "existing", techId }),
  };
}

function attachedId(result: ResolveExtractedTechResult): string {
  if (result.kind !== "attached") {
    throw new Error("技術に結び付きませんでした");
  }
  return result.techId;
}

function stallAliasReads(db: D1Database, readers: number): D1Database {
  let remaining = readers;
  let openGate: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  const prepare = db.prepare.bind(db);

  return new Proxy(db, {
    get(target, property, receiver) {
      if (property !== "prepare") {
        const value: unknown = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
      return (query: string) => {
        const statement = prepare(query);
        if (!query.includes("alias_key IN")) {
          return statement;
        }
        return stallAliasStatement(statement, async () => {
          remaining -= 1;
          if (remaining === 0) {
            openGate();
          }
          await gate;
        });
      };
    },
  });
}

function stallAliasStatement(
  statement: D1PreparedStatement,
  afterRead: () => Promise<void>,
): D1PreparedStatement {
  return new Proxy(statement, {
    get(target, property, receiver) {
      if (property === "bind") {
        return (...values: readonly unknown[]) =>
          stallAliasStatement(target.bind(...values), afterRead);
      }
      if (property === "all") {
        return async () => {
          const rows = await target.all();
          await afterRead();
          return rows;
        };
      }
      return Reflect.get(target, property, receiver);
    },
  });
}

async function expectAliasesOwnedBy(
  techId: string,
  keys: readonly string[],
): Promise<void> {
  const aliases = await env.DB.prepare(
    "SELECT alias_key, tech_id FROM tech_aliases ORDER BY alias_key",
  ).all<{ alias_key: string; tech_id: string }>();
  expect(aliases.results).toEqual(
    keys.map((key) => ({ alias_key: key, tech_id: techId })),
  );
}

async function linkedTechId(memoId: string): Promise<string | null> {
  const link = await env.DB.prepare(
    "SELECT tech_id FROM memo_techs WHERE memo_id = ?",
  )
    .bind(memoId)
    .first<{ tech_id: string }>();
  return link?.tech_id ?? null;
}
