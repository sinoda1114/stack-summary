import type { EditUndo } from "./edit-undo";

export type SubcategoryChoice = {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
};

export async function listSubcategoryChoices(
  db: D1Database,
): Promise<SubcategoryChoice[]> {
  const listed = await db
    .prepare(
      `SELECT s.id, s.name, s.category_id, c.name AS category_name
       FROM subcategories s
       JOIN categories c ON c.id = s.category_id
       ORDER BY c.sort_order, s.name`,
    )
    .all<{ id: string; name: string; category_id: string; category_name: string }>();
  return listed.results.map((row) => ({
    id: row.id,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.category_name,
  }));
}

export async function createUserSubcategory(
  db: D1Database,
  input: { categoryId: string; name: string; now: string },
): Promise<{ ok: true; id: string; undo: EditUndo } | { ok: false; code: "invalid" | "not_found" | "name_taken" }> {
  const name = input.name.trim();
  if (name.length === 0) {
    return { ok: false, code: "invalid" };
  }
  const category = await db
    .prepare("SELECT id FROM categories WHERE id = ?")
    .bind(input.categoryId)
    .first();
  if (category === null) {
    return { ok: false, code: "not_found" };
  }
  const sort = await db
    .prepare(
      `SELECT COALESCE(MAX(sort_order), 0) + 1 AS next
       FROM subcategories WHERE category_id = ?`,
    )
    .bind(input.categoryId)
    .first<{ next: number }>();
  const id = crypto.randomUUID();
  try {
    await db
      .prepare(
        `INSERT INTO subcategories (
           id, category_id, name, sort_order, created_by, reviewed, created_at
         ) VALUES (?, ?, ?, ?, 'user', 1, ?)`,
      )
      .bind(id, input.categoryId, name, sort?.next ?? 1, input.now)
      .run();
  } catch (error) {
    if (isUnique(error)) {
      return { ok: false, code: "name_taken" };
    }
    throw error;
  }
  return { ok: true, id, undo: { kind: "subcategory_added", id, categoryId: input.categoryId, name } };
}

export async function patchSubcategory(
  db: D1Database,
  id: string,
  patch: { name?: string; categoryId?: string; reviewed?: boolean; now?: string },
): Promise<{ ok: true; undo?: EditUndo } | { ok: false; code: "not_found" | "invalid" | "name_taken" }> {
  const current = await db
    .prepare("SELECT id, category_id, name FROM subcategories WHERE id = ?")
    .bind(id)
    .first<{ id: string; category_id: string; name: string }>();
  if (current === null) {
    return { ok: false, code: "not_found" };
  }
  const name = patch.name === undefined ? current.name : patch.name.trim();
  if (name.length === 0) {
    return { ok: false, code: "invalid" };
  }
  const categoryId = patch.categoryId ?? current.category_id;
  if (patch.categoryId !== undefined) {
    const category = await db
      .prepare("SELECT id FROM categories WHERE id = ?")
      .bind(categoryId)
      .first();
    if (category === null) {
      return { ok: false, code: "not_found" };
    }
  }
  const reviewed = patch.reviewed === true ? 1 : null;
  const statements: D1PreparedStatement[] = [
    db.prepare("SELECT name FROM subcategories WHERE id = ?").bind(id),
    reviewed === null
      ? db
          .prepare("UPDATE subcategories SET name = ?, category_id = ? WHERE id = ?")
          .bind(name, categoryId, id)
      : db
          .prepare(
            "UPDATE subcategories SET name = ?, category_id = ?, reviewed = 1 WHERE id = ?",
          )
          .bind(name, categoryId, id),
  ];
  if (categoryId !== current.category_id) {
    if (patch.now === undefined) {
      throw new Error("移動の時刻がありません");
    }
    statements.push(markUserClassified(db, id, patch.now), settleCategories(db, patch.now));
  }
  try {
    const [read] = await db.batch<{ name: string }>(statements);
    const before = read?.results[0]?.name;
    if (before === undefined) {
      return { ok: false, code: "not_found" };
    }
    return patch.name === undefined || patch.categoryId !== undefined || patch.reviewed !== undefined
      ? { ok: true }
      : { ok: true, undo: { kind: "subcategory_name", id, before, after: name } };
  } catch (error) {
    if (isUnique(error)) {
      return { ok: false, code: "name_taken" };
    }
    throw error;
  }
}

export async function mergeSubcategory(
  db: D1Database,
  input: { sourceId: string; intoId: string; now: string },
): Promise<{ ok: true } | { ok: false; code: "self_merge" | "not_found" }> {
  if (input.sourceId === input.intoId) {
    return { ok: false, code: "self_merge" };
  }
  const into = await db
    .prepare("SELECT id FROM subcategories WHERE id = ?")
    .bind(input.intoId)
    .first<{ id: string }>();
  const source = await db
    .prepare("SELECT id FROM subcategories WHERE id = ?")
    .bind(input.sourceId)
    .first<{ id: string }>();
  if (into === null || source === null) {
    return { ok: false, code: "not_found" };
  }
  await db.batch(mergeStatements(db, input.sourceId, input.intoId, input.now));
  return { ok: true };
}

/** 小分類の中の技術を別の小分類へ移し、空いた小分類を消す。移した技術は、並べた技術の後ろに置く。 */
export function mergeStatements(
  db: D1Database,
  sourceId: string,
  intoId: string,
  now: string,
): D1PreparedStatement[] {
  return [
    markUserClassified(db, sourceId, now),
    db
      .prepare(
        `INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id)
         SELECT tech_id, ? FROM tech_subcategories WHERE subcategory_id = ?`,
      )
      .bind(intoId, sourceId),
    db.prepare("DELETE FROM subcategories WHERE id = ?").bind(sourceId),
    settleCategories(db, now),
  ];
}

/** 小分類の中の技術を、利用者が分類したものにする。小分類を消す前に呼ぶ。 */
export function markUserClassified(db: D1Database, subcategoryId: string, now: string): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE techs SET classified_by = 'user', updated_at = ?
       WHERE id IN (SELECT tech_id FROM tech_subcategories WHERE subcategory_id = ?)`,
    )
    .bind(now, subcategoryId);
}

/**
 * 技術の大分類を、置いてある小分類に合わせる（FR-20）。今の大分類に置き場所が残っていれば変えない。
 * どの小分類にも無い技術には触れない。技術の置き場所か、小分類の大分類を変えた後に呼ぶ。
 */
export function settleCategories(db: D1Database, now: string): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE techs
       SET updated_at = ?,
           category_id = (
             SELECT s.category_id FROM tech_subcategories ts
             JOIN subcategories s ON s.id = ts.subcategory_id
             JOIN categories c ON c.id = s.category_id
             WHERE ts.tech_id = techs.id
             ORDER BY c.sort_order, c.id LIMIT 1
           )
       WHERE id IN (SELECT tech_id FROM tech_subcategories)
         AND NOT EXISTS (
           SELECT 1 FROM tech_subcategories ts
           JOIN subcategories s ON s.id = ts.subcategory_id
           WHERE ts.tech_id = techs.id AND s.category_id = techs.category_id
         )`,
    )
    .bind(now);
}

export function isUnique(error: unknown): boolean {
  return error instanceof Error && error.message.toLowerCase().includes("unique");
}
