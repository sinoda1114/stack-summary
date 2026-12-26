export const MAX_STARS = 5;

export function isStars(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_STARS;
}

/** 押したときの次の数。一番上の次は 0 に戻る。 */
export function nextStars(stars: number): number {
  return stars >= MAX_STARS ? 0 : stars + 1;
}
