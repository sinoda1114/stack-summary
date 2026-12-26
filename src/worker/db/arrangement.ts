import { z } from "zod";
import { isUnique, markUserClassified, mergeStatements, settleCategories } from "./subcategory-admin";

/** 技術の置き場所と、その大分類。前後で比べるための文字列にする。 */
const PLACEMENT = `(
  SELECT json_group_array(place) FROM (
    SELECT json_array(s.id, s.category_id) AS place
    FROM tech_subcategories ts JOIN subcategories s ON s.id = ts.subcategory_id
    WHERE ts.tech_id = techs.id ORDER BY s.id
  )
)`;

const linkSchema = z.object({
  tech_id: z.string(),
  subcategory_id: z.string(),
  sort_order: z.number().nullable(),
});

const undoSchema = z.object({
  /** 消した小分類。 */
  removedSubcategories: z.array(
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
  /** 別の大分類へ移した小分類。 */
  movedSubcategories: z.array(z.object({ id: z.string(), from: z.string(), to: z.string() })),
  subcategoryOrder: z.array(z.object({ id: z.string(), category_id: z.string(), sort_order: z.number() })),
  techs: z.array(
    z.object({
      id: z.string(),
      category_id: z.string().nullable(),
      classified_by: z.enum(["user", "model"]).nullable(),
      /** 操作の直後の分類。これと違えば、その後に分類が変わっている。 */
      after: z.object({ category_id: z.string().nullable(), placement: z.string() }),
    }),
  ),
  removedLinks: z.array(linkSchema),
  addedLinks: z.array(linkSchema.omit({ sort_order: true })),
  linkOrder: z.array(linkSchema),
});

/** 操作で変えた項目だけの控え。画面は中身を見ずに持ち、「元に戻す」でそのまま送り返す。 */
export type ArrangementUndo = z.infer<typeof undoSchema>;

export type ArrangementResult =
  | { ok: true; undo: ArrangementUndo }
  | { ok: false; code: "not_found" | "invalid" | "name_taken" };

export function parseArrangementUndo(value: unknown): ArrangementUndo | null {
  const parsed = undoSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * 技術を小分類 toId に置く。fromId からは外し、ほかの小分類には残す。
 * fromId が null なら、今の置き場所を残したまま toId にも置く。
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
  const tech = await db.prepare("SELECT id FROM techs WHERE id = ?").bind(input.techId).first();
  const to = await db.prepare("SELECT id FROM subcategories WHERE id = ?").bind(input.toId).first();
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
        .prepare("UPDATE techs SET classified_by = 'user', updated_at = ? WHERE id = ?")
        .bind(input.now, input.techId),
      db
        .prepare("DELETE FROM tech_subcategories WHERE tech_id = ? AND subcategory_id = ?")
        .bind(input.techId, input.fromId),
      db
        .prepare(
          // 移してきたときは後ろに置く。並べ足す先にもうあれば、並べた順を保つ。
          `INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES (?1, ?2)
           ON CONFLICT(tech_id, subcategory_id) DO UPDATE SET sort_order = iif(?3 IS NULL, sort_order, NULL)`,
        )
        .bind(input.techId, input.toId, input.fromId),
      settleCategories(db, input.now),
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
    { techIds: input.fromId === input.toId ? [] : [input.techId], reorderedId: input.toId },
    statements,
    input.now,
  );
}

/** 技術を小分類から外す。ほかの小分類には残す。 */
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
  const statements = [
    db
      .prepare("UPDATE techs SET classified_by = 'user', updated_at = ? WHERE id = ?")
      .bind(input.now, input.techId),
    db
      .prepare("DELETE FROM tech_subcategories WHERE tech_id = ? AND subcategory_id = ?")
      .bind(input.techId, input.subcategoryId),
    settleCategories(db, input.now),
  ];
  return apply(db, { techIds: [input.techId] }, statements, input.now);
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
      markUserClassified(db, input.id, input.now),
      settleCategories(db, input.now),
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
    {
      orderedCategoryId: input.categoryId,
      moved: moving ? { id: input.id, from: current.category_id, to: input.categoryId } : undefined,
    },
    statements,
    input.now,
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
      : await db.prepare("SELECT id FROM subcategories WHERE id = ?").bind(input.moveToId).first();
  if (current === null || (input.moveToId !== null && target === null)) {
    return { ok: false, code: "not_found" };
  }
  const statements =
    input.moveToId !== null
      ? mergeStatements(db, input.id, input.moveToId, input.now)
      : [
          markUserClassified(db, input.id, input.now),
          db.prepare("DELETE FROM subcategories WHERE id = ?").bind(input.id),
          settleCategories(db, input.now),
        ];
  return apply(db, { removedId: input.id }, statements, input.now);
}

/**
 * 操作で変えた項目だけを戻す。その後に保存された名前、移動、分類、置き場所には触れない。
 * その後に消えた技術は飛ばし、後から入った技術は、その小分類に残す。
 */
export async function restoreArrangement(
  db: D1Database,
  undo: ArrangementUndo,
  now: string,
): Promise<{ ok: true } | { ok: false; code: "name_taken" }> {
  const statements = [
    // 置き場所を操作の直後と比べるので、ほかの行を戻す前に行う。
    db
      .prepare(
        `UPDATE techs
         SET category_id = old.value ->> 'category_id',
             classified_by = old.value ->> 'classified_by',
             updated_at = ?2
         FROM json_each(?1) AS old
         WHERE techs.id = old.value ->> 'id'
           AND techs.category_id IS old.value ->> '$.after.category_id'
           AND ${PLACEMENT} = old.value ->> '$.after.placement'`,
      )
      .bind(JSON.stringify(undo.techs), now),
    db
      .prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
         SELECT value ->> 'id', value ->> 'category_id', value ->> 'name', value ->> 'sort_order',
                value ->> 'created_by', value ->> 'reviewed', value ->> 'created_at'
         FROM json_each(?) WHERE true
         ON CONFLICT(id) DO NOTHING`,
      )
      .bind(JSON.stringify(undo.removedSubcategories)),
    db
      .prepare(
        `UPDATE subcategories SET category_id = old.value ->> 'from'
         FROM json_each(?) AS old
         WHERE subcategories.id = old.value ->> 'id' AND subcategories.category_id = old.value ->> 'to'`,
      )
      .bind(JSON.stringify(undo.movedSubcategories)),
    db
      .prepare(
        `UPDATE subcategories SET sort_order = old.value ->> 'sort_order'
         FROM json_each(?) AS old
         WHERE subcategories.id = old.value ->> 'id'
           AND subcategories.category_id = old.value ->> 'category_id'`,
      )
      .bind(JSON.stringify(undo.subcategoryOrder)),
    db
      .prepare(
        `DELETE FROM tech_subcategories
         WHERE (tech_id, subcategory_id) IN (
           SELECT value ->> 'tech_id', value ->> 'subcategory_id' FROM json_each(?)
         )`,
      )
      .bind(JSON.stringify(undo.addedLinks)),
    db
      .prepare(
        `INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id, sort_order)
         SELECT t.id, s.id, old.value ->> 'sort_order'
         FROM json_each(?) AS old
         JOIN techs t ON t.id = old.value ->> 'tech_id'
         JOIN subcategories s ON s.id = old.value ->> 'subcategory_id'`,
      )
      .bind(JSON.stringify(undo.removedLinks)),
    db
      .prepare(
        `UPDATE tech_subcategories
         SET sort_order = old.value ->> 'sort_order'
         FROM json_each(?) AS old
         WHERE tech_subcategories.tech_id = old.value ->> 'tech_id'
           AND tech_subcategories.subcategory_id = old.value ->> 'subcategory_id'`,
      )
      .bind(JSON.stringify(undo.linkOrder)),
    settleCategories(db, now),
  ];
  return (await batch(db, statements)) === null ? { ok: false, code: "name_taken" } : { ok: true };
}

/** 操作で変わるもの。 */
type Affected = {
  /** 置き場所が変わる技術。 */
  techIds?: string[];
  /** 中の技術の順番が変わる小分類。 */
  reorderedId?: string;
  /** 小分類の順番が変わる大分類。 */
  orderedCategoryId?: string;
  moved?: { id: string; from: string; to: string };
  removedId?: string;
};

type SubcategoryRow = ArrangementUndo["removedSubcategories"][number];
type LinkRow = z.infer<typeof linkSchema>;
type TechRow = Omit<ArrangementUndo["techs"][number], "after">;
type TechAfter = { id: string; category_id: string | null; placement: string };

/** 前後の行の読み取りと書き込みを、1 つのトランザクションで行う。 */
async function apply(
  db: D1Database,
  affected: Affected,
  statements: D1PreparedStatement[],
  now: string,
): Promise<ArrangementResult> {
  const results = await batch(db, [
    ...rowsBefore(db, affected),
    ...statements,
    // 置き場所が変わる技術は、どの操作でも updated_at が now になる。
    db.prepare(`SELECT id, category_id, ${PLACEMENT} AS placement FROM techs WHERE updated_at = ?`).bind(now),
  ]);
  if (results === null) {
    return { ok: false, code: "name_taken" };
  }
  const subcategories = rowsOf<SubcategoryRow>(results[0]);
  const links = rowsOf<LinkRow>(results[2]);
  const after = new Map(rowsOf<TechAfter>(results.at(-1)).map((row) => [row.id, row]));
  const techs = rowsOf<TechRow>(results[1]).flatMap((tech) => {
    const row = after.get(tech.id);
    return row === undefined
      ? []
      : [{ ...tech, after: { category_id: row.category_id, placement: row.placement } }];
  });
  const linksAfter = techs.flatMap((tech) =>
    placedIn(tech.after.placement).map((id) => ({ tech_id: tech.id, subcategory_id: id })),
  );
  return {
    ok: true,
    undo: undoSchema.parse({
      removedSubcategories: subcategories.filter((row) => row.id === affected.removedId),
      movedSubcategories: affected.moved === undefined ? [] : [affected.moved],
      subcategoryOrder: affected.orderedCategoryId === undefined ? [] : subcategories,
      techs,
      removedLinks: links.filter((link) => !linksAfter.some((other) => sameLink(link, other))),
      addedLinks: linksAfter.filter((link) => !links.some((other) => sameLink(link, other))),
      linkOrder: rowsOf<LinkRow>(results[3]),
    }),
  };
}

function rowsBefore(db: D1Database, affected: Affected): D1PreparedStatement[] {
  const techIds = JSON.stringify(affected.techIds ?? []);
  const subcategoryId = affected.moved?.id ?? affected.removedId ?? null;
  const techs = `SELECT value FROM json_each(?1)
    UNION SELECT tech_id FROM tech_subcategories WHERE subcategory_id = ?2`;
  return [
    db
      .prepare(
        `SELECT id, category_id, name, sort_order, created_by, reviewed, created_at
         FROM subcategories WHERE category_id = ? OR id = ?`,
      )
      .bind(affected.orderedCategoryId ?? null, subcategoryId),
    db
      .prepare(`SELECT id, category_id, classified_by FROM techs WHERE id IN (${techs})`)
      .bind(techIds, subcategoryId),
    db
      .prepare(`SELECT tech_id, subcategory_id, sort_order FROM tech_subcategories WHERE tech_id IN (${techs})`)
      .bind(techIds, subcategoryId),
    db
      .prepare("SELECT tech_id, subcategory_id, sort_order FROM tech_subcategories WHERE subcategory_id = ?")
      .bind(affected.reorderedId ?? null),
  ];
}

function rowsOf<T>(result: D1Result | undefined): T[] {
  return (result?.results ?? []) as T[];
}

function placedIn(placement: string): string[] {
  return (JSON.parse(placement) as string[]).map((place) => (JSON.parse(place) as [string, string])[0]);
}

type Link = { tech_id: string; subcategory_id: string };

function sameLink(left: Link, right: Link): boolean {
  return left.tech_id === right.tech_id && left.subcategory_id === right.subcategory_id;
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
