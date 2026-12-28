export function tagDisplayName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\p{White_Space}+/gu, " ");
}

export function tagNameKey(name: string): string | null {
  const key = tagDisplayName(name).toLowerCase();
  return key.length === 0 ? null : key;
}

/** 種類や大文字だけが違う同じ名前のタグを 1 つに見せる。印ごとに、先に来た名前を使う。 */
export function shownTagNames(rows: Iterable<{ name: string }>): Map<string, string> {
  const shown = new Map<string, string>();
  for (const { name } of rows) {
    const key = tagNameKey(name);
    if (key !== null && !shown.has(key)) {
      shown.set(key, name);
    }
  }
  return shown;
}
