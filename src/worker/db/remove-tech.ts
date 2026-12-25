import { z } from "zod";
import { isUnique } from "./subcategory-admin";

const undoSchema = z.object({
  tech: z.object({
    id: z.string(),
    name: z.string(),
    name_key: z.string(),
    category_id: z.string().nullable(),
    status: z.enum(["adopted", "want_to_try", "watching", "rejected", "unrated"]),
    status_by: z.enum(["user", "model"]),
    reason: z.string().nullable(),
    reason_by: z.enum(["user", "model"]).nullable(),
    classified_by: z.enum(["user", "model"]).nullable(),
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
});

/** 消した技術の行。画面は中身を見ずに持ち、「元に戻す」でそのまま送り返す。 */
export type RemovedTech = z.infer<typeof undoSchema>;

export function parseRemovedTech(value: unknown): RemovedTech | null {
  const parsed = undoSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** 技術を消す。メモは残し、技術の名前を言及として書くので、メモの画面から登録し直せる。 */
export async function removeTech(db: D1Database, id: string): Promise<RemovedTech | null> {
  const read = (sql: string) => db.prepare(sql).bind(id);
  // 別名や紐づけの行は、技術を消すと外部キーで一緒に消える。
  const [tech, aliases, memos, tags, subcategories, relations, mentions] = await db.batch([
    read(
      `SELECT id, name, name_key, category_id, status, status_by, reason, reason_by,
              classified_by, prompt_version, created_at, updated_at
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
  });
}

/** 消した技術を戻す。その後に消えたメモ、タグ、小分類、相手の技術との紐づけは飛ばす。 */
export async function restoreTech(
  db: D1Database,
  removed: RemovedTech,
): Promise<{ ok: true } | { ok: false; code: "name_taken" }> {
  const { tech } = removed;
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO techs (id, name, name_key, category_id, status, status_by, reason, reason_by,
                              classified_by, prompt_version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          tech.id,
          tech.name,
          tech.name_key,
          tech.category_id,
          tech.status,
          tech.status_by,
          tech.reason,
          tech.reason_by,
          tech.classified_by,
          tech.prompt_version,
          tech.created_at,
          tech.updated_at,
        ),
      db
        .prepare(
          `INSERT INTO tech_aliases (alias_key, alias, tech_id, source)
           SELECT value ->> 'alias_key', value ->> 'alias', ?2, value ->> 'source' FROM json_each(?1)`,
        )
        .bind(JSON.stringify(removed.aliases), tech.id),
      db
        .prepare(
          `INSERT INTO memo_techs (memo_id, tech_id, relation)
           SELECT m.id, ?2, old.value ->> 'relation'
           FROM json_each(?1) AS old JOIN memos m ON m.id = old.value ->> 'memo_id'`,
        )
        .bind(JSON.stringify(removed.memos), tech.id),
      db
        .prepare(
          `INSERT INTO tech_tags (tech_id, tag_id, source)
           SELECT ?2, g.id, old.value ->> 'source'
           FROM json_each(?1) AS old JOIN tags g ON g.id = old.value ->> 'tag_id'`,
        )
        .bind(JSON.stringify(removed.tags), tech.id),
      db
        .prepare(
          `INSERT INTO tech_subcategories (tech_id, subcategory_id, sort_order)
           SELECT ?2, s.id, old.value ->> 'sort_order'
           FROM json_each(?1) AS old
           JOIN subcategories s ON s.id = old.value ->> 'subcategory_id' AND s.category_id = ?3`,
        )
        .bind(JSON.stringify(removed.subcategories), tech.id, tech.category_id),
      db
        .prepare(
          `INSERT INTO tech_relations (from_tech_id, to_tech_id, kind)
           SELECT f.id, t.id, old.value ->> 'kind'
           FROM json_each(?) AS old
           JOIN techs f ON f.id = old.value ->> 'from_tech_id'
           JOIN techs t ON t.id = old.value ->> 'to_tech_id'`,
        )
        .bind(JSON.stringify(removed.relations)),
      db
        .prepare(
          `DELETE FROM memo_mentions
           WHERE name = ?2 AND memo_id IN (SELECT value ->> 'memo_id' FROM json_each(?1))`,
        )
        .bind(JSON.stringify(removed.mentions), tech.name),
    ]);
  } catch (error) {
    if (isUnique(error)) {
      return { ok: false, code: "name_taken" };
    }
    throw error;
  }
  return { ok: true };
}
