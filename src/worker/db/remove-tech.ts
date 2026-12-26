import { z } from "zod";
import { TECH_STATUS_LABELS, type BuiltInStatus } from "../../shared/labels";
import { MAX_STARS } from "../../shared/stars";
import { isUnique, settleCategories } from "./subcategory-admin";

const BUILT_IN = Object.keys(TECH_STATUS_LABELS) as [BuiltInStatus, ...BuiltInStatus[]];

const undoSchema = z.object({
  tech: z.object({
    id: z.string(),
    name: z.string(),
    name_key: z.string(),
    category_id: z.string().nullable(),
    status: z.enum(BUILT_IN),
    own_status: z.string().nullable().default(null),
    status_by: z.enum(["user", "model"]),
    reason: z.string().nullable(),
    reason_by: z.enum(["user", "model"]).nullable(),
    // この列が無かった版で消した技術も、開いたままの画面から戻せるようにする。
    site_url: z.string().nullable().default(null),
    classified_by: z.enum(["user", "model"]).nullable(),
    // スターが無い版で消した内容も、戻せるようにする。
    stars: z.number().int().min(0).max(MAX_STARS).default(0),
    prompt_version: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
  }),
  aliases: z.array(
    z.object({ alias_key: z.string(), alias: z.string(), source: z.enum(["user", "model"]) }),
  ),
  memos: z.array(z.object({ memo_id: z.string(), relation: z.enum(["subject", "comparison"]) })),
  tags: z.array(z.object({ tag_id: z.string(), source: z.enum(["user", "model"]) })),
  subcategories: z.array(z.object({ subcategory_id: z.string(), sort_order: z.number().nullable() })),
  relations: z.array(
    z.object({
      from_tech_id: z.string(),
      to_tech_id: z.string(),
      kind: z.enum(["runs_on", "depends_on", "related"]),
    }),
  ),
  /** 消したときに言及を足したメモ。もとからあった言及は含まない。 */
  mentions: z.array(z.object({ memo_id: z.string() })),
  /** 消したときに控えた名前のキー。前から控えにあったキーは含まない。控えが無い版で消した内容は空にする。 */
  skipped: z.array(z.object({ name_key: z.string() })).default([]),
});

/** 消した技術の行。画面は中身を見ずに持ち、「元に戻す」でそのまま送り返す。 */
export type RemovedTech = z.infer<typeof undoSchema>;

export function parseRemovedTech(value: unknown): RemovedTech | null {
  const parsed = undoSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** 技術を消す。メモは残し、技術の名前を言及として書くので、メモの画面から登録し直せる。名前と別名は控え、取り込みで作り直さない。 */
export async function removeTech(db: D1Database, id: string, now: string): Promise<RemovedTech | null> {
  const read = (sql: string) => db.prepare(sql).bind(id);
  // 別名や紐づけの行は、技術を消すと外部キーで一緒に消える。
  const [tech, aliases, memos, tags, subcategories, relations, mentions, skipped] = await db.batch([
    read(
      `SELECT id, name, name_key, category_id, status, own_status, status_by, reason, reason_by, site_url,
              classified_by, stars, prompt_version, created_at, updated_at
       FROM techs WHERE id = ?`,
    ),
    read("SELECT alias_key, alias, source FROM tech_aliases WHERE tech_id = ?"),
    read("SELECT memo_id, relation FROM memo_techs WHERE tech_id = ?"),
    read("SELECT tag_id, source FROM tech_tags WHERE tech_id = ?"),
    read("SELECT subcategory_id, sort_order FROM tech_subcategories WHERE tech_id = ?"),
    read("SELECT from_tech_id, to_tech_id, kind FROM tech_relations WHERE from_tech_id = ?1 OR to_tech_id = ?1"),
    read(
      `INSERT INTO memo_mentions (memo_id, name)
       SELECT mt.memo_id, t.name FROM memo_techs mt JOIN techs t ON t.id = mt.tech_id
       WHERE mt.tech_id = ?
       ON CONFLICT(memo_id, name) DO NOTHING
       RETURNING memo_id`,
    ),
    // 次の取り込みで同じ名前が出ても、技術として作り直さない。
    db
      .prepare(
        `INSERT INTO skipped_tech_names (name_key, name, created_at)
         -- 正式名のキーが別名の表に無い技術もあるので、両方から集める。
         SELECT name_key, name, ?2 FROM techs WHERE id = ?1
         UNION
         SELECT alias_key, alias, ?2 FROM tech_aliases WHERE tech_id = ?1
         ON CONFLICT(name_key) DO NOTHING
         RETURNING name_key`,
      )
      .bind(id, now),
    read("DELETE FROM techs WHERE id = ?"),
  ]);
  const row = tech?.results[0];
  if (row === undefined) {
    return null;
  }
  return undoSchema.parse({
    tech: row,
    aliases: aliases?.results,
    memos: memos?.results,
    tags: tags?.results,
    subcategories: subcategories?.results,
    relations: relations?.results,
    mentions: mentions?.results,
    skipped: skipped?.results,
  });
}

/** 消した技術を戻す。その後に消えた状態、メモ、タグ、小分類、相手の技術との紐づけは飛ばす。 */
export async function restoreTech(
  db: D1Database,
  removed: RemovedTech,
  now: string,
): Promise<{ ok: true } | { ok: false; code: "name_taken" }> {
  const payload = JSON.stringify(removed);
  const write = (sql: string) => db.prepare(sql).bind(payload);
  try {
    await db.batch([
      write(
        `INSERT INTO techs (id, name, name_key, category_id, status, own_status, status_by, reason, reason_by, site_url,
                            classified_by, stars, prompt_version, created_at, updated_at)
         SELECT tech ->> 'id', tech ->> 'name', tech ->> 'name_key', tech ->> 'category_id',
                tech ->> 'status',
                (SELECT s.id FROM tech_statuses s WHERE s.id = tech ->> 'own_status'),
                tech ->> 'status_by', tech ->> 'reason', tech ->> 'reason_by', tech ->> 'site_url',
                tech ->> 'classified_by', tech ->> 'stars', tech ->> 'prompt_version',
                tech ->> 'created_at', tech ->> 'updated_at'
         FROM (SELECT ?1 -> '$.tech' AS tech)`,
      ),
      write(
        `INSERT INTO tech_aliases (alias_key, alias, tech_id, source)
         SELECT value ->> 'alias_key', value ->> 'alias', ?1 ->> '$.tech.id', value ->> 'source'
         FROM json_each(?1, '$.aliases')`,
      ),
      write(
        `INSERT INTO memo_techs (memo_id, tech_id, relation)
         SELECT m.id, ?1 ->> '$.tech.id', old.value ->> 'relation'
         FROM json_each(?1, '$.memos') AS old JOIN memos m ON m.id = old.value ->> 'memo_id'`,
      ),
      write(
        `INSERT INTO tech_tags (tech_id, tag_id, source)
         SELECT ?1 ->> '$.tech.id', g.id, old.value ->> 'source'
         FROM json_each(?1, '$.tags') AS old JOIN tags g ON g.id = old.value ->> 'tag_id'`,
      ),
      write(
        `INSERT INTO tech_subcategories (tech_id, subcategory_id, sort_order)
         SELECT t.id, s.id, old.value ->> 'sort_order'
         FROM json_each(?1, '$.subcategories') AS old
         JOIN techs t ON t.id = ?1 ->> '$.tech.id'
         JOIN subcategories s ON s.id = old.value ->> 'subcategory_id'`,
      ),
      write(
        `INSERT INTO tech_relations (from_tech_id, to_tech_id, kind)
         SELECT f.id, t.id, old.value ->> 'kind'
         FROM json_each(?1, '$.relations') AS old
         JOIN techs f ON f.id = old.value ->> 'from_tech_id'
         JOIN techs t ON t.id = old.value ->> 'to_tech_id'`,
      ),
      settleCategories(db, now),
      // この操作で控えた名前だけを外す。別の技術を消したときの控えは残す。
      write(
        `DELETE FROM skipped_tech_names
         WHERE name_key IN (SELECT value ->> 'name_key' FROM json_each(?1, '$.skipped'))`,
      ),
      write(
        `DELETE FROM memo_mentions
         WHERE name = ?1 ->> '$.tech.name'
           AND memo_id IN (SELECT value ->> 'memo_id' FROM json_each(?1, '$.mentions'))`,
      ),
    ]);
  } catch (error) {
    if (isUnique(error)) {
      return { ok: false, code: "name_taken" };
    }
    throw error;
  }
  return { ok: true };
}
