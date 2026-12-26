import { aliasKey } from "../ingest/normalize";

export type MergeFailure = "self_merge" | "not_found" | "reason_conflict";

type TechRow = {
  id: string;
  name: string;
  name_key: string;
  reason: string | null;
  reason_by: string | null;
};

/** 残す側が未評価で、統合元に状態がある。足した状態が付いている間、status は 'unrated' になる。 */
const INHERITS_STATUS = `(techs.status = 'unrated' AND techs.own_status IS NULL
  AND (source.status <> 'unrated' OR source.own_status IS NOT NULL))`;

/** 残す側が未分類で、統合元に分類がある。 */
const INHERITS_CATEGORY = "(techs.category_id IS NULL AND source.category_id IS NOT NULL)";

export async function mergeTech(
  db: D1Database,
  input: {
    sourceId: string;
    intoId: string;
    reasonChoice?: "into" | "source";
    now: string;
  },
): Promise<{ ok: true } | { ok: false; code: MergeFailure }> {
  if (input.sourceId === input.intoId) {
    return { ok: false, code: "self_merge" };
  }
  const into = await loadTech(db, input.intoId);
  const source = await loadTech(db, input.sourceId);
  if (into === null || source === null) {
    return { ok: false, code: "not_found" };
  }
  const reason = chosenReason(source, into, input.reasonChoice);
  if (reason === null) {
    return { ok: false, code: "reason_conflict" };
  }
  const statements: D1PreparedStatement[] = [
    // 残す側が未分類かどうかで決めるので、大分類を書く前に移す。
    db
      .prepare(
        `UPDATE OR IGNORE tech_subcategories SET tech_id = ?1
         WHERE tech_id = ?2
           AND (SELECT category_id FROM techs WHERE id = ?1) IS NULL`,
      )
      .bind(into.id, source.id),
    // 理由のほかは、読んだ後に保存された値も失わないよう、ここで読む。
    db
      .prepare(
        `UPDATE techs
         SET status = CASE WHEN ${INHERITS_STATUS} THEN source.status ELSE techs.status END,
             own_status = CASE WHEN ${INHERITS_STATUS} THEN source.own_status ELSE techs.own_status END,
             status_by = CASE WHEN ${INHERITS_STATUS} THEN source.status_by ELSE techs.status_by END,
             category_id = COALESCE(techs.category_id, source.category_id),
             classified_by = CASE WHEN ${INHERITS_CATEGORY} THEN source.classified_by ELSE techs.classified_by END,
             reason = ?,
             reason_by = ?,
             stars = MAX(techs.stars, source.stars),
             site_url = COALESCE(techs.site_url, source.site_url),
             updated_at = ?
         FROM techs AS source
         WHERE techs.id = ? AND source.id = ?`,
      )
      .bind(reason.reason, reason.reasonBy, input.now, into.id, source.id),
    db
      .prepare(
        `DELETE FROM tech_tags
         WHERE tech_id = ?
           AND tag_id IN (SELECT tag_id FROM tech_tags WHERE tech_id = ?)`,
      )
      .bind(source.id, into.id),
    db
      .prepare("UPDATE tech_tags SET tech_id = ? WHERE tech_id = ?")
      .bind(into.id, source.id),
    db
      .prepare(
        `DELETE FROM memo_techs
         WHERE tech_id = ?
           AND memo_id IN (SELECT memo_id FROM memo_techs WHERE tech_id = ?)`,
      )
      .bind(source.id, into.id),
    db
      .prepare("UPDATE memo_techs SET tech_id = ? WHERE tech_id = ?")
      .bind(into.id, source.id),
    db
      .prepare("UPDATE tech_aliases SET tech_id = ? WHERE tech_id = ?")
      .bind(into.id, source.id),
  ];
  const nameKey = aliasKey(source.name);
  if (nameKey !== null) {
    statements.push(
      db
        .prepare(
          `INSERT INTO tech_aliases (alias_key, alias, tech_id, source)
           VALUES (?, ?, ?, 'user')
           ON CONFLICT(alias_key) DO UPDATE SET
             tech_id = excluded.tech_id,
             alias = excluded.alias,
             source = 'user'`,
        )
        .bind(nameKey, source.name, into.id),
    );
  }
  statements.push(
    ...relationMoveStatements(db, source.id, into.id),
  );
  statements.push(db.prepare("DELETE FROM techs WHERE id = ?").bind(source.id));
  await db.batch(statements);
  return { ok: true };
}

function chosenReason(
  source: TechRow,
  into: TechRow,
  choice: "into" | "source" | undefined,
): { reason: string | null; reasonBy: string | null } | null {
  const sourceHas = hasText(source.reason);
  const intoHas = hasText(into.reason);
  if (sourceHas && intoHas) {
    if (choice === "into") {
      return { reason: into.reason, reasonBy: into.reason_by };
    }
    if (choice === "source") {
      return { reason: source.reason, reasonBy: source.reason_by };
    }
    return null;
  }
  if (sourceHas) {
    return { reason: source.reason, reasonBy: source.reason_by };
  }
  return { reason: into.reason, reasonBy: into.reason_by };
}

function relationMoveStatements(
  db: D1Database,
  sourceId: string,
  intoId: string,
): D1PreparedStatement[] {
  const neighbors = `(
    SELECT to_tech_id AS tech_id FROM tech_relations WHERE from_tech_id = ?2
    UNION
    SELECT from_tech_id AS tech_id FROM tech_relations WHERE to_tech_id = ?2
  )`;
  return [
    db
      .prepare(
        `DELETE FROM tech_relations
         WHERE (from_tech_id = ?1 AND to_tech_id = ?2)
            OR (from_tech_id = ?2 AND to_tech_id = ?1)`,
      )
      .bind(sourceId, intoId),
    db
      .prepare(
        `DELETE FROM tech_relations
         WHERE from_tech_id = ?1
           AND to_tech_id IN ${neighbors}`,
      )
      .bind(sourceId, intoId),
    db
      .prepare(
        `DELETE FROM tech_relations
         WHERE to_tech_id = ?1
           AND from_tech_id IN ${neighbors}`,
      )
      .bind(sourceId, intoId),
    db
      .prepare("UPDATE tech_relations SET from_tech_id = ? WHERE from_tech_id = ?")
      .bind(intoId, sourceId),
    db
      .prepare("UPDATE tech_relations SET to_tech_id = ? WHERE to_tech_id = ?")
      .bind(intoId, sourceId),
  ];
}

function hasText(value: string | null): boolean {
  return value !== null && value.trim().length > 0;
}

async function loadTech(db: D1Database, id: string): Promise<TechRow | null> {
  return db
    .prepare(
      `SELECT id, name, name_key, reason, reason_by
       FROM techs WHERE id = ?`,
    )
    .bind(id)
    .first<TechRow>();
}
