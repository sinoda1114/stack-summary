export type TagKind = "topic" | "vendor" | "project";

export function tagDisplayName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\p{White_Space}+/gu, " ");
}

export function tagNameKey(name: string): string | null {
  const key = tagDisplayName(name).toLowerCase();
  return key.length === 0 ? null : key;
}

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

// 絞り込みは種類を分けないので、同じ名前のタグは 1 つにまとめる。
export async function listTechTags(db: D1Database): Promise<{ name: string }[]> {
  const listed = await db
    .prepare(
      `SELECT name FROM tags
       WHERE id IN (SELECT tag_id FROM tech_tags)
       ORDER BY name_key IS NULL, name`,
    )
    .all<{ name: string }>();
  const byKey = new Map<string, string>();
  for (const row of listed.results) {
    const key = tagNameKey(row.name);
    if (key !== null && !byKey.has(key)) {
      byKey.set(key, row.name);
    }
  }
  return [...byKey.values()]
    .sort((left, right) => left.localeCompare(right, "ja"))
    .map((name) => ({ name }));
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
