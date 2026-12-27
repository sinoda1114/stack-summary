import { z } from "zod";
import { isUnique, markUserClassified, mergeStatements, settleCategories } from "./subcategory-admin";

const subcategorySchema = z.object({
  id: z.string(),
  category_id: z.string(),
  name: z.string(),
  sort_order: z.number(),
  created_by: z.enum(["ai", "user"]),
  reviewed: z.number(),
  created_at: z.string(),
});

const techSchema = z.object({
  id: z.string(),
  category_id: z.string().nullable(),
  classified_by: z.enum(["user", "model"]).nullable(),
  /** 置いてある小分類と、その大分類の id を並べた JSON。 */
  places: z.string(),
});

const linkSchema = z.object({
  tech_id: z.string(),
  subcategory_id: z.string(),
  sort_order: z.number().nullable(),
});

type Link = z.infer<typeof linkSchema>;

const undoSchema = z.object({
  /** 消した小分類。 */
  removed: z.array(subcategorySchema),
  /** 大分類か順番が変わった小分類。 */
  moved: z.array(z.object({ before: subcategorySchema, after: subcategorySchema })),
  /** 分類が変わった技術。 */
  techs: z.array(z.object({ before: techSchema, after: techSchema })),
  /** 外した置き場所。 */
  unplaced: z.array(linkSchema),
  /** 足した置き場所。 */
  placed: z.array(linkSchema),
  /** 順番だけが変わった置き場所。 */
  order: z.array(linkSchema),
});

/**
 * 操作で変わった所だけの、前の値。after は操作の直後の値で、そこから変わっていれば後の保存なので戻さない。
 * 画面は中身を見ずに持ち、「元に戻す」でそのまま送り返す。
 */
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
    {
      categoryIds: [],
      subcategoryIds: [],
      techIds: input.fromId === input.toId ? [] : [input.techId],
      reorderedId: input.toId,
    },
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
  return apply(
    db,
    { categoryIds: [], subcategoryIds: [], techIds: [input.techId], reorderedId: null },
    [
      db
        .prepare("UPDATE techs SET classified_by = 'user', updated_at = ? WHERE id = ?")
        .bind(input.now, input.techId),
      db
        .prepare("DELETE FROM tech_subcategories WHERE tech_id = ? AND subcategory_id = ?")
        .bind(input.techId, input.subcategoryId),
      settleCategories(db, input.now),
    ],
    input.now,
  );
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
    { categoryIds: [input.categoryId], subcategoryIds: moving ? [input.id] : [], techIds: [], reorderedId: null },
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
  return apply(
    db,
    { categoryIds: [], subcategoryIds: [input.id], techIds: [], reorderedId: null },
    statements,
    input.now,
  );
}

/**
 * 操作で変わった所だけを前に戻す。その後に別の画面や取り込みが変えた所と、消えた技術や小分類は飛ばす。
 * 後から入った技術は、その小分類に残す。
 */
export async function restoreArrangement(
  db: D1Database,
  undo: ArrangementUndo,
  now: string,
): Promise<{ ok: true } | { ok: false; code: "name_taken" }> {
  const statements = [
    // 置き場所の大分類を操作の直後と比べるので、小分類を戻す前に行う。
    db
      .prepare(
        // 後から置き場所を変えた技術は、利用者の分類のままにして、次の取り込みに変えさせない。
        `UPDATE techs
         SET category_id = old.value ->> '$.before.category_id',
             classified_by = iif(
               ${PLACES} = old.value ->> '$.after.places',
               old.value ->> '$.before.classified_by',
               classified_by
             ),
             updated_at = ?2
         FROM json_each(?1) AS old
         WHERE techs.id = old.value ->> '$.before.id'
           AND techs.category_id IS old.value ->> '$.after.category_id'
           AND techs.classified_by IS old.value ->> '$.after.classified_by'`,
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
      .bind(JSON.stringify(undo.removed)),
    db
      .prepare(
        // 大分類を移した小分類は、まだそこにあれば戻す。順番だけの小分類は、どれも並べ直されていなければ戻す。
        `UPDATE subcategories
         SET category_id = old.value ->> '$.before.category_id',
             sort_order = old.value ->> '$.before.sort_order'
         FROM json_each(?1) AS old
         WHERE subcategories.id = old.value ->> '$.before.id'
           AND subcategories.category_id = old.value ->> '$.after.category_id'
           AND (
             old.value ->> '$.before.category_id' <> old.value ->> '$.after.category_id'
             OR NOT EXISTS (
               SELECT 1 FROM json_each(?1) AS saved
               JOIN subcategories s ON s.id = saved.value ->> '$.after.id'
               WHERE s.category_id = saved.value ->> '$.after.category_id'
                 AND s.sort_order <> saved.value ->> '$.after.sort_order'
             )
           )`,
      )
      .bind(JSON.stringify(undo.moved)),
    db
      .prepare(
        // 後から大分類だけを選び直した技術には足さない。足すと、選び直した大分類が置き場所に合わせて変わる。
        // 置き場所の有無で見分けるので、足した置き場所を外す前に行う。
        `INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id, sort_order)
         SELECT t.id, s.id, old.value ->> 'sort_order'
         FROM json_each(?1) AS old
         JOIN techs t ON t.id = old.value ->> 'tech_id'
         JOIN subcategories s ON s.id = old.value ->> 'subcategory_id'
         JOIN json_each(?2) AS tech ON t.id = tech.value ->> '$.before.id'
         WHERE t.category_id IS tech.value ->> '$.before.category_id'
           OR EXISTS (SELECT 1 FROM tech_subcategories ts WHERE ts.tech_id = t.id)`,
      )
      .bind(JSON.stringify(undo.unplaced), JSON.stringify(undo.techs)),
    db
      .prepare(
        `DELETE FROM tech_subcategories
         WHERE (tech_id, subcategory_id) IN (
           SELECT value ->> 'tech_id', value ->> 'subcategory_id' FROM json_each(?)
         )`,
      )
      .bind(JSON.stringify(undo.placed)),
    db
      .prepare(
        `UPDATE tech_subcategories
         SET sort_order = old.value ->> 'sort_order'
         FROM json_each(?) AS old
         WHERE tech_subcategories.tech_id = old.value ->> 'tech_id'
           AND tech_subcategories.subcategory_id = old.value ->> 'subcategory_id'`,
      )
      .bind(JSON.stringify(undo.order)),
    settleCategories(db, now),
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

/** 前の行の読み取り、書き込み、後の行の読み取りを、1 つのトランザクションで行う。 */
async function apply(
  db: D1Database,
  affected: Affected,
  statements: D1PreparedStatement[],
  now: string,
): Promise<ArrangementResult> {
  const reads = affectedRows(db, affected, now);
  const results = await batch(db, [...reads, ...statements, ...reads]);
  if (results === null) {
    return { ok: false, code: "name_taken" };
  }
  const before = parseRows(results.slice(0, reads.length));
  const after = parseRows(results.slice(-reads.length));
  return { ok: true, undo: changes(before, after) };
}

const PLACES = `(SELECT json_group_array(place) FROM (
  SELECT json_array(s.id, s.category_id) AS place
  FROM tech_subcategories ts JOIN subcategories s ON s.id = ts.subcategory_id
  WHERE ts.tech_id = techs.id ORDER BY s.id
))`;

function affectedRows(db: D1Database, affected: Affected, now: string): D1PreparedStatement[] {
  const subcategoryIds = JSON.stringify(affected.subcategoryIds);
  const techIds = JSON.stringify(affected.techIds);
  // 操作は、分類を変えた技術の updated_at を now にする。消した小分類の中にあった技術も、後の行を読める。
  const techs = `SELECT value FROM json_each(?1)
    UNION SELECT tech_id FROM tech_subcategories
    WHERE subcategory_id IN (SELECT value FROM json_each(?2))
    UNION SELECT id FROM techs WHERE updated_at = ?3`;
  return [
    db
      .prepare(
        `SELECT id, category_id, name, sort_order, created_by, reviewed, created_at
         FROM subcategories
         WHERE category_id IN (SELECT value FROM json_each(?1)) OR id IN (SELECT value FROM json_each(?2))`,
      )
      .bind(JSON.stringify(affected.categoryIds), subcategoryIds),
    db
      .prepare(`SELECT id, category_id, classified_by, ${PLACES} AS places FROM techs WHERE id IN (${techs})`)
      .bind(techIds, subcategoryIds, now),
    db
      .prepare(
        `SELECT tech_id, subcategory_id, sort_order FROM tech_subcategories
         WHERE tech_id IN (${techs}) OR subcategory_id = ?4`,
      )
      .bind(techIds, subcategoryIds, now, affected.reorderedId),
  ];
}

const rowsSchema = z.tuple([z.array(subcategorySchema), z.array(techSchema), z.array(linkSchema)]);

type Rows = z.infer<typeof rowsSchema>;

function parseRows(results: D1Result[]): Rows {
  return rowsSchema.parse(results.map((result) => result.results));
}

function changes(before: Rows, after: Rows): ArrangementUndo {
  const [subcategories, techs, links] = before;
  const [subcategoriesAfter, techsAfter, linksAfter] = after;
  const find = (rows: readonly Link[], link: Link) =>
    rows.find((row) => row.tech_id === link.tech_id && row.subcategory_id === link.subcategory_id);
  return {
    removed: subcategories.filter(({ id }) => !subcategoriesAfter.some((row) => row.id === id)),
    moved: changedPairs(subcategories, subcategoriesAfter),
    techs: changedPairs(techs, techsAfter),
    unplaced: links.filter((link) => find(linksAfter, link) === undefined),
    // 前の行に無い技術は、settleCategories が大分類を直しただけなので、置き場所を外さない。
    placed: linksAfter.filter(
      (link) => find(links, link) === undefined && techs.some(({ id }) => id === link.tech_id),
    ),
    order: links.filter((link) => {
      const next = find(linksAfter, link);
      return next !== undefined && next.sort_order !== link.sort_order;
    }),
  };
}

function changedPairs<T extends { id: string }>(before: readonly T[], after: readonly T[]): { before: T; after: T }[] {
  return before.flatMap((row) => {
    const next = after.find(({ id }) => id === row.id);
    return next === undefined || JSON.stringify(next) === JSON.stringify(row) ? [] : [{ before: row, after: next }];
  });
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
