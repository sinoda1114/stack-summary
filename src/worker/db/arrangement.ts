import { z } from "zod";

const undoSchema = z.object({
  subcategories: z.array(
    z.object({
      id: z.string(),
      category_id: z.string(),
      name: z.string(),
      sort_order: z.number(),
      created_by: z.enum(["ai", "user"]),
      reviewed: z.number(),
      created_at: z.string(),
    }),
  ),
  techs: z.array(
    z.object({
      id: z.string(),
      category_id: z.string().nullable(),
      classified_by: z.enum(["user", "model"]).nullable(),
    }),
  ),
  links: z.array(
    z.object({
      tech_id: z.string(),
      subcategory_id: z.string(),
      sort_order: z.number().nullable(),
    }),
  ),
});

/** 操作の前の行。画面は中身を見ずに持ち、「元に戻す」でそのまま送り返す。 */
export type ArrangementUndo = z.infer<typeof undoSchema>;

export type ArrangementResult =
  | { ok: true; undo: ArrangementUndo }
  | { ok: false; code: "not_found" | "invalid" | "name_taken" };

export function parseArrangementUndo(value: unknown): ArrangementUndo | null {
  const parsed = undoSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * 技術を小分類 toId に置く。fromId からは外し、同じ大分類のほかの小分類には残す。
 * order は置いた後の toId の並び。無ければ、並べた技術の後ろに置く。
 */
export async function placeTech(
  db: D1Database,
  input: {
    techId: string;
    fromId: string | null;
    toId: string;
    order: readonly string[] | null;
    now: string;
  },
): Promise<ArrangementResult> {
  const tech = await db
    .prepare("SELECT category_id FROM techs WHERE id = ?")
    .bind(input.techId)
    .first<{ category_id: string | null }>();
  const to = await db
    .prepare("SELECT category_id FROM subcategories WHERE id = ?")
    .bind(input.toId)
    .first<{ category_id: string }>();
  if (tech === null || to === null) {
    return { ok: false, code: "not_found" };
  }
  const undo = await snapshot(db, { categoryIds: [], subcategoryIds: [input.toId], techIds: [input.techId] });
  const statements: D1PreparedStatement[] = [];
  if (input.fromId !== input.toId) {
    statements.push(
      db
        .prepare("UPDATE techs SET category_id = ?, classified_by = 'user', updated_at = ? WHERE id = ?")
        .bind(to.category_id, input.now, input.techId),
      db
        .prepare(
          `DELETE FROM tech_subcategories
           WHERE tech_id = ?1
             AND (subcategory_id = ?2
                  OR subcategory_id IN (SELECT id FROM subcategories WHERE category_id <> ?3))`,
        )
        .bind(input.techId, input.fromId, to.category_id),
      db
        .prepare("INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id) VALUES (?, ?)")
        .bind(input.techId, input.toId),
    );
  }
  if (input.order !== null) {
    statements.push(
      db
        .prepare(
          `UPDATE tech_subcategories
           SET sort_order = (SELECT key FROM json_each(?1) WHERE value = tech_id)
           WHERE subcategory_id = ?2`,
        )
        .bind(JSON.stringify(input.order), input.toId),
    );
  }
  if (statements.length > 0) {
    await db.batch(statements);
  }
  return { ok: true, undo };
}

/** 小分類を大分類 categoryId に置き、その大分類の小分類を order の順に並べる。 */
export async function placeSubcategory(
  db: D1Database,
  input: { id: string; categoryId: string; order: readonly string[]; now: string },
): Promise<ArrangementResult> {
  const current = await db
    .prepare("SELECT category_id FROM subcategories WHERE id = ?")
    .bind(input.id)
    .first<{ category_id: string }>();
  const category = await db
    .prepare("SELECT id FROM categories WHERE id = ?")
    .bind(input.categoryId)
    .first();
  if (current === null || category === null) {
    return { ok: false, code: "not_found" };
  }
  if (!input.order.includes(input.id)) {
    return { ok: false, code: "invalid" };
  }
  const moving = current.category_id !== input.categoryId;
  const undo = await snapshot(db, {
    categoryIds: [input.categoryId],
    subcategoryIds: moving ? [input.id] : [],
    techIds: [],
  });
  const statements: D1PreparedStatement[] = [];
  if (moving) {
    statements.push(
      db.prepare("UPDATE subcategories SET category_id = ? WHERE id = ?").bind(input.categoryId, input.id),
      ...followSubcategory(db, input.id, input.categoryId, input.now),
    );
  }
  statements.push(
    db
      .prepare(
        `UPDATE subcategories
         SET sort_order = (SELECT key + 1 FROM json_each(?1) WHERE value = subcategories.id)
         WHERE category_id = ?2 AND id IN (SELECT value FROM json_each(?1))`,
      )
      .bind(JSON.stringify(input.order), input.categoryId),
  );
  return apply(db, statements, undo);
}

/** 小分類を消す。中の技術は消さず、moveToId へ移すか、大分類だけを残す。 */
export async function removeSubcategory(
  db: D1Database,
  input: { id: string; moveToId: string | null; now: string },
): Promise<ArrangementResult> {
  if (input.id === input.moveToId) {
    return { ok: false, code: "invalid" };
  }
  const current = await db.prepare("SELECT id FROM subcategories WHERE id = ?").bind(input.id).first();
  const target =
    input.moveToId === null
      ? null
      : await db
          .prepare("SELECT category_id FROM subcategories WHERE id = ?")
          .bind(input.moveToId)
          .first<{ category_id: string }>();
  if (current === null || (input.moveToId !== null && target === null)) {
    return { ok: false, code: "not_found" };
  }
  const undo = await snapshot(db, { categoryIds: [], subcategoryIds: [input.id], techIds: [] });
  const statements: D1PreparedStatement[] = [];
  if (target === null) {
    statements.push(
      db
        .prepare(
          `UPDATE techs SET classified_by = 'user', updated_at = ?
           WHERE id IN (SELECT tech_id FROM tech_subcategories WHERE subcategory_id = ?)`,
        )
        .bind(input.now, input.id),
    );
  } else {
    statements.push(
      ...followSubcategory(db, input.id, target.category_id, input.now),
      db
        .prepare(
          `INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id)
           SELECT tech_id, ? FROM tech_subcategories WHERE subcategory_id = ?`,
        )
        .bind(input.moveToId, input.id),
    );
  }
  statements.push(db.prepare("DELETE FROM subcategories WHERE id = ?").bind(input.id));
  await db.batch(statements);
  return { ok: true, undo };
}

/** 操作の前の行に戻す。その後に消えた技術は飛ばし、後から入った技術には触れない。 */
export async function restoreArrangement(
  db: D1Database,
  undo: ArrangementUndo,
  now: string,
): Promise<{ ok: true } | { ok: false; code: "name_taken" }> {
  const techs = JSON.stringify(undo.techs);
  const restored = await apply(
    db,
    [
      db
        .prepare(
          `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
           SELECT value ->> 'id', value ->> 'category_id', value ->> 'name', value ->> 'sort_order',
                  value ->> 'created_by', value ->> 'reviewed', value ->> 'created_at'
           FROM json_each(?) WHERE true
           ON CONFLICT(id) DO UPDATE SET
             category_id = excluded.category_id, name = excluded.name, sort_order = excluded.sort_order`,
        )
        .bind(JSON.stringify(undo.subcategories)),
      db
        .prepare(
          `UPDATE techs
           SET category_id = old.value ->> 'category_id',
               classified_by = old.value ->> 'classified_by',
               updated_at = ?2
           FROM json_each(?1) AS old
           WHERE techs.id = old.value ->> 'id'`,
        )
        .bind(techs, now),
      db
        .prepare(
          `DELETE FROM tech_subcategories
           WHERE tech_id IN (SELECT value ->> 'id' FROM json_each(?))`,
        )
        .bind(techs),
      db
        .prepare(
          `INSERT INTO tech_subcategories (tech_id, subcategory_id, sort_order)
           SELECT t.id, s.id, old.value ->> 'sort_order'
           FROM json_each(?) AS old
           JOIN techs t ON t.id = old.value ->> 'tech_id'
           JOIN subcategories s ON s.id = old.value ->> 'subcategory_id' AND s.category_id = t.category_id`,
        )
        .bind(JSON.stringify(undo.links)),
    ],
    undo,
  );
  return restored.ok ? { ok: true } : { ok: false, code: "name_taken" };
}

/** 小分類の中の技術を、その大分類へ連れていく。別の大分類の小分類からは外す(FR-20)。 */
function followSubcategory(
  db: D1Database,
  subcategoryId: string,
  categoryId: string,
  now: string,
): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `UPDATE techs SET category_id = ?, classified_by = 'user', updated_at = ?
         WHERE id IN (SELECT tech_id FROM tech_subcategories WHERE subcategory_id = ?)`,
      )
      .bind(categoryId, now, subcategoryId),
    db
      .prepare(
        `DELETE FROM tech_subcategories
         WHERE subcategory_id <> ?1
           AND tech_id IN (SELECT tech_id FROM tech_subcategories WHERE subcategory_id = ?1)
           AND subcategory_id IN (SELECT id FROM subcategories WHERE category_id <> ?2)`,
      )
      .bind(subcategoryId, categoryId),
  ];
}

async function snapshot(
  db: D1Database,
  target: { categoryIds: string[]; subcategoryIds: string[]; techIds: string[] },
): Promise<ArrangementUndo> {
  const categoryIds = JSON.stringify(target.categoryIds);
  const subcategoryIds = JSON.stringify(target.subcategoryIds);
  const techIds = JSON.stringify(target.techIds);
  const affected = `SELECT value FROM json_each(?1)
    UNION SELECT tech_id FROM tech_subcategories
    WHERE subcategory_id IN (SELECT value FROM json_each(?2))`;
  const [subcategories, techs, links] = await Promise.all([
    db
      .prepare(
        `SELECT id, category_id, name, sort_order, created_by, reviewed, created_at
         FROM subcategories
         WHERE category_id IN (SELECT value FROM json_each(?1)) OR id IN (SELECT value FROM json_each(?2))`,
      )
      .bind(categoryIds, subcategoryIds)
      .all<ArrangementUndo["subcategories"][number]>(),
    db
      .prepare(`SELECT id, category_id, classified_by FROM techs WHERE id IN (${affected})`)
      .bind(techIds, subcategoryIds)
      .all<ArrangementUndo["techs"][number]>(),
    db
      .prepare(
        `SELECT tech_id, subcategory_id, sort_order FROM tech_subcategories WHERE tech_id IN (${affected})`,
      )
      .bind(techIds, subcategoryIds)
      .all<ArrangementUndo["links"][number]>(),
  ]);
  return { subcategories: subcategories.results, techs: techs.results, links: links.results };
}

async function apply(
  db: D1Database,
  statements: D1PreparedStatement[],
  undo: ArrangementUndo,
): Promise<{ ok: true; undo: ArrangementUndo } | { ok: false; code: "name_taken" }> {
  try {
    await db.batch(statements);
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes("unique")) {
      return { ok: false, code: "name_taken" };
    }
    throw error;
  }
  return { ok: true, undo };
}
