import { isBuiltInStatus, TECH_STATUS_LABELS, type BuiltInStatus, type TechStatus } from "../../shared/labels";
import { STATUS_LIMIT, type CountedStatus, type StatusIconName } from "../../shared/statuses";
import { isUnique } from "./subcategory-admin";

/** 技術 t の今の状態。利用者が足した状態は own_status に入る。 */
export const STATUS_OF_T = "COALESCE(t.own_status, t.status)";

export function statusColumns(id: TechStatus): [status: BuiltInStatus, ownStatus: string | null] {
  return isBuiltInStatus(id) ? [id, null] : ["unrated", id];
}

export type StatusSaved = { ok: true; id: string } | { ok: false; code: "name_taken" | "too_many" | "not_found" };

export async function listStatuses(db: D1Database): Promise<CountedStatus[]> {
  const listed = await db
    .prepare(
      `SELECT s.id, s.name, s.icon, s.sort_order AS sortOrder,
              (SELECT COUNT(*) FROM techs t WHERE ${STATUS_OF_T} = s.id) AS count
       FROM tech_statuses s ORDER BY s.sort_order, s.id`,
    )
    .all<CountedStatus>();
  return listed.results;
}

/** 状態の id から名前を引く。未評価も含む。 */
export async function loadStatusNames(db: D1Database): Promise<Map<string, string>> {
  const listed = await db.prepare("SELECT id, name FROM tech_statuses").all<{ id: string; name: string }>();
  return new Map([["unrated", TECH_STATUS_LABELS.unrated], ...listed.results.map((row) => [row.id, row.name] as const)]);
}

export async function statusExists(db: D1Database, id: string): Promise<boolean> {
  return isBuiltInStatus(id) || (await db.prepare("SELECT 1 FROM tech_statuses WHERE id = ?").bind(id).first()) !== null;
}

export async function addStatus(db: D1Database, input: { name: string; icon: StatusIconName }): Promise<StatusSaved> {
  const id = crypto.randomUUID();
  return saved(async () => {
    const added = await db
      .prepare(
        `INSERT INTO tech_statuses (id, name, icon, sort_order)
         SELECT ?, ?, ?, (SELECT MAX(sort_order) + 1 FROM tech_statuses)
         WHERE (SELECT COUNT(*) FROM tech_statuses) < ?`,
      )
      .bind(id, input.name, input.icon, STATUS_LIMIT)
      .run();
    return added.meta.changes === 0 ? { ok: false, code: "too_many" } : { ok: true, id };
  });
}

export async function changeStatus(
  db: D1Database,
  id: string,
  input: { name: string; icon: StatusIconName },
): Promise<StatusSaved> {
  return saved(async () => {
    const changed = await db
      .prepare("UPDATE tech_statuses SET name = ?, icon = ? WHERE id = ?")
      .bind(input.name, input.icon, id)
      .run();
    return changed.meta.changes === 0 ? { ok: false, code: "not_found" } : { ok: true, id };
  });
}

/** 利用者が足した状態を消す。付いていた技術は、外部キーで未評価に戻る。 */
export async function removeStatus(db: D1Database, id: string): Promise<boolean> {
  const removed = await db.prepare("DELETE FROM tech_statuses WHERE id = ? RETURNING id").bind(id).all();
  return removed.results.length > 0;
}

async function saved(write: () => Promise<StatusSaved>): Promise<StatusSaved> {
  try {
    return await write();
  } catch (error) {
    if (isUnique(error)) {
      return { ok: false, code: "name_taken" };
    }
    throw error;
  }
}
