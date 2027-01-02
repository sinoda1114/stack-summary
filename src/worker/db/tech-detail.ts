import type { TechStatus } from "../../shared/labels";
import type { EditUndo } from "./edit-undo";
import { STATUS_OF_T, statusColumns, statusExists } from "./statuses";
import { settleCategories } from "./subcategory-admin";
import { upsertTag } from "./tags";

export type TechDetail = {
  id: string;
  name: string;
  status: TechStatus;
  statusBy: "user" | "model";
  reason: string | null;
  reasonBy: "user" | "model" | null;
  siteUrl: string | null;
  categoryId: string | null;
  subcategoryIds: string[];
  classifiedBy: "user" | "model" | null;
  updatedAt: string;
  aliases: { key: string; label: string; source: "user" | "model" }[];
  tags: { name: string; kind: "topic" | "vendor" | "project"; source: "user" | "model" }[];
  memos: {
    id: string;
    title: string;
    body: string;
    memoDate: string | null;
    relation: "subject" | "comparison";
  }[];
};

export async function listTechSummaries(
  db: D1Database,
): Promise<{ id: string; name: string; status: TechStatus }[]> {
  const listed = await db
    .prepare(`SELECT t.id, t.name, ${STATUS_OF_T} AS status FROM techs t ORDER BY t.name`)
    .all<{ id: string; name: string; status: TechStatus }>();
  return listed.results;
}

export async function loadTechDetail(
  db: D1Database,
  id: string,
): Promise<TechDetail | null> {
  const tech = await db
    .prepare(
      `SELECT t.id, t.name, ${STATUS_OF_T} AS status, t.status_by, t.reason, t.reason_by, t.site_url, t.category_id,
              t.classified_by, t.updated_at
       FROM techs t WHERE t.id = ?`,
    )
    .bind(id)
    .first<{
      id: string;
      name: string;
      status: string;
      status_by: string;
      reason: string | null;
      reason_by: string | null;
      site_url: string | null;
      category_id: string | null;
      classified_by: string | null;
      updated_at: string;
    }>();
  if (tech === null) {
    return null;
  }
  const subcategories = await db
    .prepare(
      `SELECT ts.subcategory_id
       FROM tech_subcategories ts
       JOIN subcategories s ON s.id = ts.subcategory_id
       JOIN categories c ON c.id = s.category_id
       WHERE ts.tech_id = ?
       ORDER BY s.category_id IS NOT ?, c.sort_order, s.sort_order, s.name`,
    )
    .bind(id, tech.category_id)
    .all<{ subcategory_id: string }>();
  const aliases = await db
    .prepare(
      `SELECT alias_key, alias, source FROM tech_aliases
       WHERE tech_id = ? ORDER BY alias`,
    )
    .bind(id)
    .all<{ alias_key: string; alias: string; source: "user" | "model" }>();
  const tags = await db
    .prepare(
      `SELECT g.name, g.kind, tt.source
       FROM tech_tags tt
       JOIN tags g ON g.id = tt.tag_id
       WHERE tt.tech_id = ?
       ORDER BY g.name`,
    )
    .bind(id)
    .all<{ name: string; kind: "topic" | "vendor" | "project"; source: "user" | "model" }>();
  const memos = await db
    .prepare(
      `SELECT m.id, m.title, m.body, m.memo_date, mt.relation
       FROM memo_techs mt
       JOIN memos m ON m.id = mt.memo_id
       WHERE mt.tech_id = ?
       ORDER BY m.memo_date IS NULL, m.memo_date DESC, m.created_at DESC`,
    )
    .bind(id)
    .all<{
      id: string;
      title: string;
      body: string;
      memo_date: string | null;
      relation: "subject" | "comparison";
    }>();
  return {
    id: tech.id,
    name: tech.name,
    status: tech.status,
    statusBy: tech.status_by === "user" ? "user" : "model",
    reason: tech.reason,
    reasonBy: tech.reason_by === "user" || tech.reason_by === "model" ? tech.reason_by : null,
    siteUrl: tech.site_url,
    categoryId: tech.category_id,
    subcategoryIds: subcategories.results.map((row) => row.subcategory_id),
    classifiedBy:
      tech.classified_by === "user" || tech.classified_by === "model"
        ? tech.classified_by
        : null,
    updatedAt: tech.updated_at,
    aliases: aliases.results.map((alias) => ({
      key: alias.alias_key,
      label: alias.alias,
      source: alias.source,
    })),
    tags: tags.results,
    memos: memos.results.map((memo) => ({
      id: memo.id,
      title: memo.title,
      body: memo.body,
      memoDate: memo.memo_date,
      relation: memo.relation,
    })),
  };
}

/** 送られた内容の誤り。メッセージはそのまま画面に出す。 */
export class InvalidTechPatch extends Error {}

export async function patchTech(
  db: D1Database,
  id: string,
  patch: {
    status?: TechStatus;
    stars?: number;
    reason?: string | null;
    siteUrl?: string | null;
    categoryId?: string | null;
    subcategoryIds?: string[];
    tags?: { name: string; kind: "topic" | "vendor" | "project" }[];
  },
  now: string,
): Promise<{ ok: true; undo?: EditUndo } | { ok: false; code: "not_found" }> {
  const current = await db
    .prepare("SELECT id, category_id FROM techs WHERE id = ?")
    .bind(id)
    .first<{ id: string; category_id: string | null }>();
  if (current === null) {
    return { ok: false, code: "not_found" };
  }
  const nextCategory =
    patch.categoryId !== undefined ? patch.categoryId : current.category_id;
  if (patch.categoryId !== undefined && patch.categoryId !== null) {
    const category = await db
      .prepare("SELECT id FROM categories WHERE id = ?")
      .bind(patch.categoryId)
      .first();
    if (category === null) {
      throw new InvalidTechPatch("大分類が見つかりません");
    }
  }
  if (patch.status !== undefined && !(await statusExists(db, patch.status))) {
    throw new InvalidTechPatch("状態が見つかりません");
  }
  if (patch.subcategoryIds !== undefined) {
    await assertSubcategories(db, patch.subcategoryIds);
  }
  // スターだけを変えたときは、最終更新と、それで決まる並びを変えない。
  const { stars, ...content } = patch;
  const assignments: string[] = ["updated_at = COALESCE(?, updated_at)"];
  const values: (string | number | null)[] = [Object.keys(content).length === 0 ? null : now];
  if (patch.status !== undefined) {
    assignments.push("status = ?", "own_status = ?", "status_by = 'user'");
    values.push(...statusColumns(patch.status));
  }
  if (stars !== undefined) {
    assignments.push("stars = ?");
    values.push(stars);
  }
  if (patch.reason !== undefined) {
    assignments.push("reason = ?", "reason_by = ?");
    values.push(patch.reason, patch.reason === null ? null : "user");
  }
  if (patch.siteUrl !== undefined) {
    assignments.push("site_url = ?");
    values.push(patch.siteUrl);
  }
  if (patch.categoryId !== undefined || patch.subcategoryIds !== undefined) {
    assignments.push("category_id = ?", "classified_by = 'user'");
    values.push(nextCategory);
  }
  const statements: D1PreparedStatement[] = [
    db.prepare(`SELECT ${STATUS_OF_T} AS status, t.stars FROM techs t WHERE t.id = ?`).bind(id),
    db
      .prepare(`UPDATE techs SET ${assignments.join(", ")} WHERE id = ?`)
      .bind(...values, id),
  ];
  if (patch.subcategoryIds !== undefined) {
    // 残す小分類の行には触れず、利用者が並べた順を保つ。
    statements.push(
      db
        .prepare(
          `DELETE FROM tech_subcategories
           WHERE tech_id = ? AND subcategory_id NOT IN (SELECT value FROM json_each(?))`,
        )
        .bind(id, JSON.stringify(patch.subcategoryIds)),
    );
    for (const subcategoryId of patch.subcategoryIds) {
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id)
             VALUES (?, ?)`,
          )
          .bind(id, subcategoryId),
      );
    }
    statements.push(settleCategories(db, now));
  } else if (patch.categoryId !== undefined) {
    // 選んだ大分類に置き場所が無ければ、小分類なしにする。
    statements.push(
      db
        .prepare(
          `DELETE FROM tech_subcategories
           WHERE tech_id = ?1
             AND NOT EXISTS (
               SELECT 1 FROM tech_subcategories ts
               JOIN subcategories s ON s.id = ts.subcategory_id
               WHERE ts.tech_id = ?1 AND s.category_id = ?2
             )`,
        )
        .bind(id, nextCategory),
    );
  }
  if (patch.tags !== undefined) {
    const tagIds: string[] = [];
    for (const tag of patch.tags) {
      if (tag.name.trim().length === 0) {
        continue;
      }
      tagIds.push(await upsertTag(db, tag));
    }
    statements.push(
      db
        .prepare("DELETE FROM tech_tags WHERE tech_id = ? AND source = 'user'")
        .bind(id),
    );
    for (const tagId of tagIds) {
      statements.push(
        db
          .prepare(
            `INSERT INTO tech_tags (tech_id, tag_id, source)
             VALUES (?, ?, 'user')
             ON CONFLICT(tech_id, tag_id) DO UPDATE SET source = 'user'`,
          )
          .bind(id, tagId),
      );
    }
  }
  const [read] = await db.batch<{ status: TechStatus; stars: number }>(statements);
  const before = read?.results[0];
  if (before === undefined) {
    return { ok: false, code: "not_found" };
  }
  if (Object.keys(patch).length > 1) {
    return { ok: true };
  }
  if (patch.status !== undefined) {
    return { ok: true, undo: { kind: "status", id, before: before.status, after: patch.status } };
  }
  return stars === undefined
    ? { ok: true }
    : { ok: true, undo: { kind: "stars", id, before: before.stars, after: stars } };
}

async function assertSubcategories(db: D1Database, subcategoryIds: readonly string[]): Promise<void> {
  if (subcategoryIds.length === 0) {
    return;
  }
  const marks = subcategoryIds.map(() => "?").join(", ");
  const found = await db
    .prepare(
      `SELECT id FROM subcategories WHERE id IN (${marks})`,
    )
    .bind(...subcategoryIds)
    .all<{ id: string }>();
  if (found.results.length !== new Set(subcategoryIds).size) {
    throw new InvalidTechPatch("小分類が見つかりません");
  }
}

export async function loadSubcategoryComparison(db: D1Database, id: string) {
  const subcategory = await db
    .prepare(
      `SELECT s.id, s.name, c.name AS category_name
       FROM subcategories s
       JOIN categories c ON c.id = s.category_id
       WHERE s.id = ?`,
    )
    .bind(id)
    .first<{ id: string; name: string; category_name: string }>();
  if (subcategory === null) {
    return null;
  }
  const techs = await db
    .prepare(
      `SELECT t.id, t.name, ${STATUS_OF_T} AS status, t.reason, t.updated_at,
              (SELECT COUNT(*) FROM memo_techs mt WHERE mt.tech_id = t.id) AS memo_count
       FROM techs t
       JOIN tech_subcategories ts ON ts.tech_id = t.id
       WHERE ts.subcategory_id = ?
       ORDER BY ts.sort_order IS NULL, ts.sort_order, t.name`,
    )
    .bind(id)
    .all<{
      id: string;
      name: string;
      status: TechStatus;
      reason: string | null;
      updated_at: string;
      memo_count: number;
    }>();
  return {
    id: subcategory.id,
    name: subcategory.name,
    categoryName: subcategory.category_name,
    techs: techs.results.map((tech) => ({
      id: tech.id,
      name: tech.name,
      status: tech.status,
      reason: tech.reason,
      updatedAt: tech.updated_at,
      memoCount: tech.memo_count,
    })),
  };
}
