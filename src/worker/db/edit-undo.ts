import { z } from "zod";
import { isStars } from "../../shared/stars";
import { statusColumns } from "./statuses";
import { isUnique } from "./subcategory-admin";

const starsSchema = z.custom<number>(isStars);
const nameSchema = z.string().regex(/\S/);

const undoSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("status"), id: z.string(), before: z.string(), after: z.string() }),
  z.object({ kind: z.literal("stars"), id: z.string(), before: starsSchema, after: starsSchema }),
  z.object({ kind: z.literal("category_name"), id: z.string(), before: nameSchema, after: nameSchema }),
  z.object({ kind: z.literal("subcategory_name"), id: z.string(), before: nameSchema, after: nameSchema }),
  z.object({ kind: z.literal("subcategory_added"), id: z.string(), categoryId: z.string(), name: nameSchema }),
]);

/** 1 つの操作の控え。before は書く直前に読んだ値、after は操作が書いた値。画面は中身を見ずに送り返す。 */
export type EditUndo = z.infer<typeof undoSchema>;

export function parseEditUndo(value: unknown): EditUndo | null {
  const parsed = undoSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function restoreEdit(
  db: D1Database,
  undo: EditUndo,
  now: string,
): Promise<{ ok: true } | { ok: false; code: "changed" | "name_taken" }> {
  try {
    const restored = await restoring(db, undo, now).all();
    if (restored.results.length > 0) {
      return { ok: true };
    }
  } catch (error) {
    if (isUnique(error)) {
      return { ok: false, code: "name_taken" };
    }
    throw error;
  }
  const gone =
    undo.kind === "subcategory_added" &&
    (await db.prepare("SELECT 1 FROM subcategories WHERE id = ?").bind(undo.id).first()) === null;
  return gone ? { ok: true } : { ok: false, code: "changed" };
}

/** 戻したときだけ行を返す。応答が届かずに送り直されても通るよう、もう戻っている値も受け付ける。 */
function restoring(db: D1Database, undo: EditUndo, now: string): D1PreparedStatement {
  switch (undo.kind) {
    case "status":
      return db
        .prepare(
          `UPDATE techs SET status = ?1, own_status = ?2,
             updated_at = CASE COALESCE(own_status, status) WHEN ?5 THEN updated_at ELSE ?3 END
           WHERE id = ?4 AND COALESCE(own_status, status) IN (?5, ?6)
             AND (?2 IS NULL OR ?2 IN (SELECT id FROM tech_statuses))
           RETURNING id`,
        )
        .bind(...statusColumns(undo.before), now, undo.id, undo.before, undo.after);
    case "stars":
      return db
        .prepare("UPDATE techs SET stars = ?1 WHERE id = ?2 AND stars IN (?1, ?3) RETURNING id")
        .bind(undo.before, undo.id, undo.after);
    case "category_name":
      return db
        .prepare("UPDATE categories SET name = ?1 WHERE id = ?2 AND name IN (?1, ?3) RETURNING id")
        .bind(undo.before, undo.id, undo.after);
    case "subcategory_name":
      return db
        .prepare("UPDATE subcategories SET name = ?1 WHERE id = ?2 AND name IN (?1, ?3) RETURNING id")
        .bind(undo.before, undo.id, undo.after);
    case "subcategory_added":
      return db
        .prepare(
          `DELETE FROM subcategories
           WHERE id = ?1 AND category_id = ?2 AND name = ?3
             AND NOT EXISTS (SELECT 1 FROM tech_subcategories WHERE subcategory_id = ?1)
           RETURNING id`,
        )
        .bind(undo.id, undo.categoryId, undo.name);
  }
}
