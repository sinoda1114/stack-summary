import { z } from "zod";
import { followSubcategory, isUnique, mergeStatements } from "./subcategory-admin";

const linkSchema = z.object({
  tech_id: z.string(),
  subcategory_id: z.string(),
  sort_order: z.number().nullable(),
});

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
  links: z.array(linkSchema),
  /** 順番だけが変わった行。戻すときも順番だけを書き、その間に保存された分類には触れない。 */
  order: z.array(linkSchema),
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
 * order に無い技術は、画面が知らない間に入ったものなので、順を保って後ろに置く。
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
  if (input.order !== null && !input.order.includes(input.techId)) {
    return { ok: false, code: "invalid" };
  }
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
        .prepare(
          `INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES (?, ?)
           ON CONFLICT(tech_id, subcategory_id) DO UPDATE SET sort_order = NULL`,
        )
        .bind(input.techId, input.toId),
    );
  }
  if (input.order !== null) {
    statements.push(
      db
        .prepare(
          `UPDATE tech_subcategories
           SET sort_order = COALESCE(
             (SELECT key + 1 FROM json_each(?1) WHERE value = tech_id),
             sort_order + json_array_length(?1)
           )
           WHERE subcategory_id = ?2`,
        )
        .bind(JSON.stringify(input.order), input.toId),
    );
  }
  return apply(
    db,
    {
      categoryIds: [],
      subcategoryIds: [],
      techIds: input.fromId === input.toId ? [] : [input.techId],
      reorderedId: input.toId,
    },
    statements,
  );
}

/** 技術を小分類から外す。同じ大分類のほかの小分類には残す。 */
export async function unplaceTech(
  db: D1Database,
  input: { techId: string; subcategoryId: string; now: string },
): Promise<ArrangementResult> {
  const placed = await db
    .prepare("SELECT 1 AS found FROM tech_subcategories WHERE tech_id = ? AND subcategory_id = ?")
    .bind(input.techId, input.subcategoryId)
    .first();
  if (placed === null) {
    return { ok: false, code: "not_found" };
  }
  return apply(db, { categoryIds: [], subcategoryIds: [], techIds: [input.techId], reorderedId: null }, [
    db
      .prepare("UPDATE techs SET classified_by = 'user', updated_at = ? WHERE id = ?")
      .bind(input.now, input.techId),
    db
      .prepare("DELETE FROM tech_subcategories WHERE tech_id = ? AND subcategory_id = ?")
      .bind(input.techId, input.subcategoryId),
  ]);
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
  return apply(
    db,
    { categoryIds: [input.categoryId], subcategoryIds: moving ? [input.id] : [], techIds: [], reorderedId: null },
    statements,
  );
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
  const statements =
    input.moveToId !== null && target !== null
      ? mergeStatements(db, input.id, { id: input.moveToId, categoryId: target.category_id }, input.now)
      : [
          db
            .prepare(
              `UPDATE techs SET classified_by = 'user', updated_at = ?
               WHERE id IN (SELECT tech_id FROM tech_subcategories WHERE subcategory_id = ?)`,
            )
            .bind(input.now, input.id),
          db.prepare("DELETE FROM subcategories WHERE id = ?").bind(input.id),
        ];
  return apply(
    db,
    { categoryIds: [], subcategoryIds: [input.id], techIds: [], reorderedId: null },
    statements,
  );
}

/** 操作の前の行に戻す。その後に消えた技術は飛ばし、後から入った技術は、その小分類に残す。 */
export async function restoreArrangement(
  db: D1Database,
  undo: ArrangementUndo,
  now: string,
): Promise<{ ok: true } | { ok: false; code: "name_taken" }> {
  const techs = JSON.stringify(undo.techs);
  const subcategories = JSON.stringify(undo.subcategories);
  const statements = [
    db
      .prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
         SELECT value ->> 'id', value ->> 'category_id', value ->> 'name', value ->> 'sort_order',
                value ->> 'created_by', value ->> 'reviewed', value ->> 'created_at'
         FROM json_each(?) WHERE true
         ON CONFLICT(id) DO UPDATE SET
           category_id = excluded.category_id, name = excluded.name, sort_order = excluded.sort_order`,
      )
      .bind(subcategories),
    db
      .prepare(
        `UPDATE techs
         SET category_id = old.value ->> 'category_id',
             classified_by = old.value ->> 'classified_by',
             updated_at = ?2
         FROM json_each(?1) AS old
         WHERE techs.id = old.value ->> 'id'
           AND (techs.category_id IS NOT old.value ->> 'category_id'
                OR techs.classified_by IS NOT old.value ->> 'classified_by')`,
      )
      .bind(techs, now),
    // 後から入った技術は、小分類が元の大分類へ戻るときに付いていく。食い違うと全体図に出なくなる。
    db
      .prepare(
        `UPDATE techs SET category_id = s.category_id, updated_at = ?3
         FROM tech_subcategories ts JOIN subcategories s ON s.id = ts.subcategory_id
         WHERE ts.tech_id = techs.id
           AND s.category_id IS NOT techs.category_id
           AND s.id IN (SELECT value ->> 'id' FROM json_each(?1))
           AND techs.id NOT IN (SELECT value ->> 'id' FROM json_each(?2))`,
      )
      .bind(subcategories, techs, now),
    db
      .prepare(
        `DELETE FROM tech_subcategories
         WHERE tech_id IN (
             SELECT tech_id FROM tech_subcategories
             WHERE subcategory_id IN (SELECT value ->> 'id' FROM json_each(?))
           )
           AND EXISTS (
             SELECT 1 FROM techs t JOIN subcategories s ON s.id = tech_subcategories.subcategory_id
             WHERE t.id = tech_subcategories.tech_id AND s.category_id IS NOT t.category_id
           )`,
      )
      .bind(subcategories),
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
    db
      .prepare(
        `UPDATE tech_subcategories
         SET sort_order = old.value ->> 'sort_order'
         FROM json_each(?) AS old
         WHERE tech_subcategories.tech_id = old.value ->> 'tech_id'
           AND tech_subcategories.subcategory_id = old.value ->> 'subcategory_id'`,
      )
      .bind(JSON.stringify(undo.order)),
  ];
  return (await batch(db, statements)) === null ? { ok: false, code: "name_taken" } : { ok: true };
}

type Affected = {
  categoryIds: string[];
  /** 中の技術の置き場所も変わる小分類。 */
  subcategoryIds: string[];
  techIds: string[];
  /** 中の技術の順番だけが変わる小分類。 */
  reorderedId: string | null;
};

/** 変える前の行の読み取りと書き込みを、1 つのトランザクションで行う。 */
async function apply(
  db: D1Database,
  affected: Affected,
  statements: D1PreparedStatement[],
): Promise<ArrangementResult> {
  const results = await batch(db, [...affectedRows(db, affected), ...statements]);
  if (results === null) {
    return { ok: false, code: "name_taken" };
  }
  const [subcategories, techs, links, order] = results;
  return {
    ok: true,
    undo: undoSchema.parse({
      subcategories: subcategories?.results,
      techs: techs?.results,
      links: links?.results,
      order: order?.results,
    }),
  };
}

function affectedRows(db: D1Database, affected: Affected): D1PreparedStatement[] {
  const subcategoryIds = JSON.stringify(affected.subcategoryIds);
  const techIds = JSON.stringify(affected.techIds);
  const techs = `SELECT value FROM json_each(?1)
    UNION SELECT tech_id FROM tech_subcategories
    WHERE subcategory_id IN (SELECT value FROM json_each(?2))`;
  return [
    db
      .prepare(
        `SELECT id, category_id, name, sort_order, created_by, reviewed, created_at
         FROM subcategories
         WHERE category_id IN (SELECT value FROM json_each(?1)) OR id IN (SELECT value FROM json_each(?2))`,
      )
      .bind(JSON.stringify(affected.categoryIds), subcategoryIds),
    db
      .prepare(`SELECT id, category_id, classified_by FROM techs WHERE id IN (${techs})`)
      .bind(techIds, subcategoryIds),
    db
      .prepare(`SELECT tech_id, subcategory_id, sort_order FROM tech_subcategories WHERE tech_id IN (${techs})`)
      .bind(techIds, subcategoryIds),
    db
      .prepare("SELECT tech_id, subcategory_id, sort_order FROM tech_subcategories WHERE subcategory_id = ?")
      .bind(affected.reorderedId),
  ];
}

/** 同じ大分類に同じ名前の小分類ができるときは null。何も書き込まれない。 */
async function batch(db: D1Database, statements: D1PreparedStatement[]): Promise<D1Result[] | null> {
  try {
    return await db.batch(statements);
  } catch (error) {
    if (isUnique(error)) {
      return null;
    }
    throw error;
  }
}
