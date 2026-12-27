import type { TechStatus } from "../shared/labels";

export type OverviewTech = {
  id: string;
  name: string;
  status: TechStatus;
  /** 評価の強さ。0 は付けていない。 */
  stars: number;
  memoCount: number;
  siteUrl: string | null;
};

export type OverviewSubcategory = { id: string; name: string; techs: OverviewTech[] };

// id が null の大分類は、まだ分類していない技術の置き場である。
export type OverviewCategory = {
  id: string | null;
  name: string;
  subcategoryCount: number;
  subcategories: OverviewSubcategory[];
  ungrouped: OverviewTech[];
};

/** 全体図の 1 行。subcategory が null の行は、小分類の無い技術。 */
export type ShelfRow = { key: string; label: string | null; subcategory: OverviewSubcategory | null; techs: OverviewTech[] };

export type TechMove = { techId: string; fromId: string | null; toId: string };
export type SubcategoryMove = { id: string; categoryId: string; order: string[] };

/** id を afterId の直後へ動かした並び。afterId が null なら先頭に置く。 */
export function insertAfter(ids: readonly string[], id: string, afterId: string | null): string[] {
  const rest = ids.filter((item) => item !== id);
  rest.splice(afterId === null ? 0 : rest.indexOf(afterId) + 1, 0, id);
  return rest;
}

export function findSubcategory(categories: readonly OverviewCategory[], id: string) {
  for (const category of categories) {
    const subcategory = category.subcategories.find((item) => item.id === id);
    if (subcategory !== undefined) {
      return { category, subcategory };
    }
  }
  return null;
}

/** 保存を待たずに画面へ出す、技術の移動の結果。移した先では後ろに置く。 */
export function withTechMoved(categories: readonly OverviewCategory[], move: TechMove): OverviewCategory[] {
  const moved = techsById(categories).get(move.techId);
  return categories.map((category) => ({
    ...category,
    subcategories: category.subcategories.map((item) => {
      if (item.id === move.toId && moved !== undefined) {
        return { ...item, techs: [...withoutTech(item.techs, move.techId), moved] };
      }
      return item.id === move.fromId ? { ...item, techs: withoutTech(item.techs, move.techId) } : item;
    }),
    ungrouped: withoutTech(category.ungrouped, move.techId),
  }));
}

/** 技術の状態かスターを変えた形。2 つ以上の小分類にある技術は、すべて変える。 */
export function withTechChanged(
  categories: readonly OverviewCategory[],
  techId: string,
  change: { status?: TechStatus; stars?: number },
): OverviewCategory[] {
  const changed = (techs: OverviewTech[]) => techs.map((tech) => (tech.id === techId ? { ...tech, ...change } : tech));
  return categories.map((category) => ({
    ...category,
    subcategories: category.subcategories.map((item) => ({ ...item, techs: changed(item.techs) })),
    ungrouped: changed(category.ungrouped),
  }));
}

/** 保存を待たずに画面へ出す、技術を消した結果。 */
export function withTechRemoved(categories: readonly OverviewCategory[], techId: string): OverviewCategory[] {
  return categories.map((category) => ({
    ...category,
    subcategories: category.subcategories.map((item) => ({ ...item, techs: withoutTech(item.techs, techId) })),
    ungrouped: withoutTech(category.ungrouped, techId),
  }));
}

function withoutTech(techs: readonly OverviewTech[], techId: string): OverviewTech[] {
  return techs.filter((tech) => tech.id !== techId);
}

/** 保存を待たずに画面へ出す、小分類の移動の結果。サーバーの placeSubcategory と同じ決まりで動かす。 */
export function withSubcategoryMoved(
  categories: readonly OverviewCategory[],
  move: SubcategoryMove,
): OverviewCategory[] {
  const found = findSubcategory(categories, move.id);
  if (found === null) {
    return [...categories];
  }
  const moving = found.category.id !== move.categoryId;
  return categories.map((category) => {
    if (category.id === move.categoryId) {
      const owned = new Map([...category.subcategories, found.subcategory].map((item) => [item.id, item]));
      const subcategories = move.order.flatMap((id) => owned.get(id) ?? []);
      return { ...category, subcategories, subcategoryCount: subcategories.length };
    }
    if (!moving || category !== found.category) {
      return category;
    }
    const subcategories = category.subcategories.filter((item) => item.id !== move.id);
    return { ...category, subcategories, subcategoryCount: subcategories.length };
  });
}

export function withRenamed(categories: readonly OverviewCategory[], id: string, name: string): OverviewCategory[] {
  return categories.map((category) => ({
    ...category,
    name: category.id === id ? name : category.name,
    subcategories: category.subcategories.map((item) => (item.id === id ? { ...item, name } : item)),
  }));
}

/** 技術の無い小分類を出しているかどうかを、開いた行と一緒に覚えるときの名前。 */
export function emptyKey(categoryId: string | null): string {
  return `${categoryId}/empty-rows`;
}

/** 大分類の行。行の中はスターの多い順にし、同じ数の中では受け取った順を保つ。 */
export function shelfRows(
  category: OverviewCategory,
  status: TechStatus | null,
  showsEmpty: boolean,
  starsForOrder: (tech: OverviewTech) => number,
  /** 状態の絞り込みから外れても残す技術の id。 */
  kept: ReadonlySet<string>,
): ShelfRow[] {
  const loose = category.ungrouped;
  // 中身が 1 種類の大分類では、小分類名を出さない(FR-27)。
  const named = category.subcategoryCount !== 1 || loose.length > 0;
  const matching = (techs: OverviewTech[]) =>
    techs
      .filter((tech) => status === null || tech.status === status || kept.has(tech.id))
      .sort((left, right) => starsForOrder(right) - starsForOrder(left));
  const rows = category.subcategories
    .map((item) => ({
      key: item.id,
      label: named ? item.name : null,
      subcategory: item,
      techs: matching(item.techs),
    }))
    .filter((row) => row.techs.length > 0 || showsEmpty);
  const ungrouped = matching(loose);
  if (ungrouped.length === 0) {
    return rows;
  }
  const label = category.subcategories.some((item) => item.techs.length > 0) ? "小分類なし" : null;
  return [...rows, { key: "ungrouped", label, subcategory: null, techs: ungrouped }];
}

export function uniqueTechs(groups: readonly { techs: readonly OverviewTech[] }[]): Map<string, OverviewTech> {
  return new Map(groups.flatMap((group) => group.techs).map((tech) => [tech.id, tech]));
}

export function techsById(categories: readonly OverviewCategory[]): Map<string, OverviewTech> {
  return uniqueTechs(categories.flatMap((category) => [...category.subcategories, { techs: category.ungrouped }]));
}
