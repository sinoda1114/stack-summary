export type ModelAnnotation = {
  memoId: string;
  techId: string;
  aliases: readonly { key: string; label: string }[];
  tagIds: readonly string[];
};

/** 渡した技術のうち、ほかの取り込みのメモにも出ているもの。 */
export async function techIdsInOtherImports(
  db: D1Database,
  importId: string,
  techIds: readonly string[],
): Promise<Set<string>> {
  const found = await db
    .prepare(
      `SELECT DISTINCT mt.tech_id
       FROM memo_techs mt
       JOIN memos m ON m.id = mt.memo_id
       WHERE m.import_id <> ? AND mt.tech_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(importId, JSON.stringify(techIds))
    .all<{ tech_id: string }>();
  return new Set(found.results.map((row) => row.tech_id));
}

/** 利用者がタグを決めた技術か。技術の id は ?1。 */
const HAS_USER_TAG =
  "EXISTS (SELECT 1 FROM tech_tags u WHERE u.tech_id = ?1 AND u.source = 'user')";

/**
 * モデルの別名とタグを入れ直す。利用者がタグを決めた技術のタグは、消しも足しもしない。keepTechIds の技術は、前の行がほかの取り込みのメモから
 * 得たものかもしれないので、消さずに足すだけにする。
 */
export async function writeModelAnnotations(
  db: D1Database,
  items: readonly ModelAnnotation[],
  scope: "aliases" | "tags",
  keepTechIds: ReadonlySet<string>,
): Promise<void> {
  if (items.length === 0) {
    return;
  }
  const statements: D1PreparedStatement[] = [];
  if (scope === "aliases") {
    for (const item of items) {
      if (!keepTechIds.has(item.techId)) {
        statements.push(staleAliasDelete(db, item));
      }
      statements.push(...item.aliases.map((alias) => aliasInsert(db, item.techId, alias)));
    }
  } else {
    const memoIds = [...new Set(items.map((item) => item.memoId))];
    for (const memoId of memoIds) {
      statements.push(
        db
          .prepare(
            "DELETE FROM memo_tags WHERE memo_id = ? AND source = 'model'",
          )
          .bind(memoId),
      );
    }
    for (const item of items) {
      if (keepTechIds.has(item.techId)) {
        continue;
      }
      statements.push(
        db
          .prepare(
            `DELETE FROM tech_tags
             WHERE tech_id = ?1 AND source = 'model' AND NOT ${HAS_USER_TAG}`,
          )
          .bind(item.techId),
      );
    }
    for (const item of items) {
      for (const tagId of item.tagIds) {
        statements.push(
          db
            .prepare(
              `INSERT INTO tech_tags (tech_id, tag_id, source)
               SELECT ?1, ?2, 'model' WHERE NOT ${HAS_USER_TAG}
               ON CONFLICT(tech_id, tag_id) DO NOTHING`,
            )
            .bind(item.techId, tagId),
        );
        statements.push(
          db
            .prepare(
              `INSERT INTO memo_tags (memo_id, tag_id, source)
               VALUES (?, ?, 'model')
               ON CONFLICT(memo_id, tag_id) DO NOTHING`,
            )
            .bind(item.memoId, tagId),
        );
      }
    }
  }
  if (statements.length === 0) {
    return;
  }
  await db.batch(statements);
}

function staleAliasDelete(db: D1Database, item: ModelAnnotation): D1PreparedStatement {
  return db
    .prepare(
      `DELETE FROM tech_aliases
       WHERE tech_id = ?1
         AND source = 'model'
         AND alias_key <> (SELECT name_key FROM techs WHERE id = ?1)
         AND alias_key NOT IN (SELECT value FROM json_each(?2))`,
    )
    .bind(item.techId, JSON.stringify(item.aliases.map((alias) => alias.key)));
}

export function aliasInsert(
  db: D1Database,
  techId: string,
  alias: { key: string; label: string },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO tech_aliases (alias_key, alias, tech_id, source)
       VALUES (?, ?, ?, 'model')
       ON CONFLICT(alias_key) DO NOTHING`,
    )
    .bind(alias.key, alias.label, techId);
}
