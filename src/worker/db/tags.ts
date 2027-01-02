import { shownTags, tagDisplayName, tagNameKey } from "../../shared/tag-name";

export type TagKind = "topic" | "vendor" | "project";

export type TechTag = { id: string; name: string };

export async function upsertTag(
  db: D1Database,
  input: { name: string; kind: TagKind },
): Promise<string> {
  const display = tagDisplayName(input.name);
  const key = tagNameKey(input.name);
  if (key === null) {
    throw new Error("タグ名が空です");
  }
  const existing = await findTag(db, input.kind, key);
  if (existing !== null) {
    return existing;
  }
  const id = crypto.randomUUID();
  try {
    await db
      .prepare(
        `INSERT INTO tags (id, name, kind, name_key)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(id, display, input.kind, key)
      .run();
    return id;
  } catch (error) {
    if (!isUnique(error)) {
      throw error;
    }
  }
  const raced = await findTag(db, input.kind, key);
  if (raced === null) {
    throw new Error("タグを保存できませんでした");
  }
  return raced;
}

/** 技術に付いているタグ。絞り込みも AI の選択肢も種類を分けないので、同じ名前は 1 つにまとめる。 */
export async function listTechTags(db: D1Database): Promise<TechTag[]> {
  const listed = await db
    .prepare(
      `SELECT id, name FROM tags
       WHERE id IN (SELECT tag_id FROM tech_tags)
       ORDER BY name_key IS NULL, name`,
    )
    .all<TechTag>();
  return [...shownTags(listed.results).values()].sort((left, right) =>
    left.name.localeCompare(right.name, "ja"),
  );
}

async function findTag(
  db: D1Database,
  kind: TagKind,
  key: string,
): Promise<string | null> {
  const listed = await db
    .prepare(
      `SELECT id, name, name_key FROM tags
       WHERE kind = ?
       ORDER BY name_key IS NULL, name`,
    )
    .bind(kind)
    .all<{ id: string; name: string; name_key: string | null }>();
  const keyed = listed.results.find((row) => row.name_key === key);
  if (keyed !== undefined) {
    return keyed.id;
  }
  const match = listed.results.find((row) => tagNameKey(row.name) === key);
  if (match === undefined) {
    return null;
  }
  try {
    await db
      .prepare("UPDATE tags SET name_key = ? WHERE id = ?")
      .bind(key, match.id)
      .run();
    return match.id;
  } catch (error) {
    if (!isUnique(error)) {
      throw error;
    }
  }
  const winner = await db
    .prepare("SELECT id FROM tags WHERE kind = ? AND name_key = ?")
    .bind(kind, key)
    .first<{ id: string }>();
  return winner?.id ?? match.id;
}

function isUnique(error: unknown): boolean {
  return error instanceof Error && error.message.toLowerCase().includes("unique");
}
