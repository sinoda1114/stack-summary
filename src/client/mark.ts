import type { TechStatus } from "../shared/labels";
import { MAX_STARS } from "../shared/stars";
import type { OverviewTech } from "./shelf";

/** 技術に付けるもの。 */
export type Mark = { status: TechStatus } | { stars: number };

export const STAR_MARKS = Array.from({ length: MAX_STARS }, (_, index) => ({ stars: index + 1 }));

export function sameMark(left: Mark, right: Mark): boolean {
  return "stars" in left ? "stars" in right && left.stars === right.stars : "status" in right && left.status === right.status;
}

export function hasMark(tech: OverviewTech, mark: Mark): boolean {
  return "stars" in mark ? tech.stars === mark.stars : tech.status === mark.status;
}

/** 選んだときに付くもの。今付いているものを選んだときは、外した形になる。 */
export function toggledMark(tech: OverviewTech, mark: Mark): Mark {
  if (!hasMark(tech, mark)) {
    return mark;
  }
  return "stars" in mark ? { stars: 0 } : { status: "unrated" };
}
