import { tagNameKey } from "../../shared/tag-name";
import type { TechStatus } from "../../shared/labels";
import { STATUS_OF_T } from "./statuses";

export type OverviewTech = {
  id: string;
  name: string;
  status: TechStatus;
  /** 評価の強さ。0 は付けていない。 */
  stars: number;
  memoCount: number;
  siteUrl: string | null;
};

export type OverviewSubcategory = {
  id: string;
  name: string;
  techs: OverviewTech[];
};

// id が null の大分類は、まだ分類していない技術の置き場である。
export type OverviewCategory = {
  id: string | null;
  name: string;
  subcategoryCount: number;
  subcategories: OverviewSubcategory[];
  ungrouped: OverviewTech[];
};

export type OverviewFilter = {
  status: TechStatus | null;
  tag: string | null;
  q: string | null;
};

export async function loadOverview(
  db: D1Database,
  filter: OverviewFilter,
): Promise<OverviewCategory[]> {
  const categories = await db
    .prepare("SELECT id, name FROM categories ORDER BY sort_order")
    .all<{ id: string; name: string }>();
  const subcategories = await db
    .prepare(
      `SELECT id, category_id, name
       FROM subcategories
       ORDER BY sort_order, name`,
    )
    .all<{ id: string; category_id: string; name: string }>();
  const techs = await db
    .prepare(
      `SELECT t.id, t.name, ${STATUS_OF_T} AS status, t.stars, t.site_url, t.category_id, ts.subcategory_id,
              (SELECT COUNT(*) FROM memo_techs mt WHERE mt.tech_id = t.id) AS memo_count
       FROM techs t
       LEFT JOIN tech_subcategories ts ON ts.tech_id = t.id
       LEFT JOIN subcategories s ON s.id = ts.subcategory_id
       WHERE (?1 IS NULL OR ${STATUS_OF_T} = ?1)
         AND (?2 IS NULL OR EXISTS (
           SELECT 1 FROM tech_tags tt
           JOIN tags g ON g.id = tt.tag_id
           WHERE tt.tech_id = t.id AND (g.name = ?2 OR g.name_key = ?4 OR lower(g.name) = ?4)
         ))
         AND (?3 IS NULL OR instr(lower(t.name), lower(?3)) > 0
              OR instr(lower(IFNULL(t.reason, '')), lower(?3)) > 0
              OR instr(lower(IFNULL(s.name, '')), lower(?3)) > 0
              OR EXISTS (
                SELECT 1 FROM tech_aliases a
                WHERE a.tech_id = t.id AND instr(lower(a.alias), lower(?3)) > 0
              )
              OR EXISTS (
                SELECT 1 FROM memo_techs mt
                JOIN memos m ON m.id = mt.memo_id
                WHERE mt.tech_id = t.id
                  AND (instr(lower(m.title), lower(?3)) > 0 OR instr(lower(m.body), lower(?3)) > 0)
              ))
       ORDER BY ts.sort_order IS NULL, ts.sort_order,
                CASE ${STATUS_OF_T}
                  WHEN 'adopted' THEN 0
                  WHEN 'want_to_try' THEN 1
                  WHEN 'watching' THEN 2
                  WHEN 'unrated' THEN 4
                  WHEN 'rejected' THEN 5
                  ELSE 3
                END, memo_count DESC, t.name COLLATE NOCASE`,
    )
    .bind(
      filter.status,
      filter.tag,
      filter.q,
      filter.tag === null ? null : tagNameKey(filter.tag),
    )
    .all<{
      id: string;
      name: string;
      status: TechStatus;
      stars: number;
      site_url: string | null;
      category_id: string | null;
      subcategory_id: string | null;
      memo_count: number;
    }>();

  const techsBySubcategory = new Map<string, OverviewTech[]>();
  const looseByCategory = new Map<string, OverviewTech[]>();
  const unclassified = new Map<string, OverviewTech>();
  for (const tech of techs.results) {
    const item = {
      id: tech.id,
      name: tech.name,
      status: tech.status,
      stars: tech.stars,
      memoCount: tech.memo_count,
      siteUrl: tech.site_url,
    };
    if (tech.category_id === null) {
      unclassified.set(tech.id, item);
      continue;
    }
    if (tech.subcategory_id === null) {
      const list = looseByCategory.get(tech.category_id) ?? [];
      list.push(item);
      looseByCategory.set(tech.category_id, list);
      continue;
    }
    const list = techsBySubcategory.get(tech.subcategory_id) ?? [];
    list.push(item);
    techsBySubcategory.set(tech.subcategory_id, list);
  }

  const filtering = filter.status !== null || filter.tag !== null || filter.q !== null;
  const classified = categories.results.flatMap((category): OverviewCategory[] => {
    const owned = subcategories.results.filter((subcategory) => subcategory.category_id === category.id);
    const loose = looseByCategory.get(category.id) ?? [];
    const groups = owned
      .map((subcategory) => ({
        id: subcategory.id,
        name: subcategory.name,
        techs: techsBySubcategory.get(subcategory.id) ?? [],
      }))
      .filter((subcategory) => !filtering || subcategory.techs.length > 0);
    if (filtering && groups.length === 0 && loose.length === 0) {
      return [];
    }
    return [
      {
        id: category.id,
        name: category.name,
        subcategoryCount: owned.length,
        subcategories: groups,
        ungrouped: loose,
      },
    ];
  });
  if (unclassified.size === 0) {
    return classified;
  }
  return [
    ...classified,
    {
      id: null,
      name: "未分類",
      subcategoryCount: 0,
      subcategories: [],
      ungrouped: [...unclassified.values()],
    },
  ];
}
