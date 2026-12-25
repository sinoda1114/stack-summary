export const MAX_STARS = 5;

/** 全体図で付ける印。状態(採用中など)とは別に持つ。 */
export type TechMarks = {
  /** 評価の強さ。0 は付けていない。 */
  stars: number;
  /** 注目。これからの動きを追う。 */
  following: boolean;
  /** お気に入り。 */
  favorite: boolean;
};

export function isStars(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_STARS;
}

/** 押したときの次の数。一番上の次は 0 に戻る。 */
export function nextStars(stars: number): number {
  return stars >= MAX_STARS ? 0 : stars + 1;
}
