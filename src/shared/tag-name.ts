export function tagDisplayName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\p{White_Space}+/gu, " ");
}

export function tagNameKey(name: string): string | null {
  const key = tagDisplayName(name).toLowerCase();
  return key.length === 0 ? null : key;
}

/** 種類や大文字だけが違う同じ名前のタグを 1 つに見せる。印ごとに、先に来た行を使う。 */
export function shownTags<T extends { name: string }>(rows: Iterable<T>): Map<string, T> {
  const shown = new Map<string, T>();
  for (const row of rows) {
    const key = tagNameKey(row.name);
    if (key !== null && !shown.has(key)) {
      shown.set(key, row);
    }
  }
  return shown;
}
