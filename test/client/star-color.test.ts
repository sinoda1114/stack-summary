import { describe, expect, it } from "vitest";
import { BUILT_IN_STATUSES } from "../../src/shared/statuses";
import { MAX_STARS } from "../../src/shared/stars";
import { statusColor } from "../../src/client/statusColor";
import { contrast, READABLE_RATIO, STAR_BACKGROUNDS, iconColorOn, starStyle } from "../../src/client/starColor";

describe("スターの色", () => {
  it("明暗の比は、黒と白で 21、同じ色で 1 になる", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("#2f6fdc", "#2f6fdc")).toBe(1);
  });

  it("5 段階あり、増えるほど濃い", () => {
    expect(STAR_BACKGROUNDS).toHaveLength(MAX_STARS);
    const depth = STAR_BACKGROUNDS.map((background) => contrast(background, "#ffffff"));
    expect(depth).toEqual([...depth].sort((left, right) => left - right));
    expect(starStyle(0)).toBeUndefined();
  });

  it("文字が白になるのは、一番上の段階だけ", () => {
    const colors = STAR_BACKGROUNDS.map((_, index) => starStyle(index + 1)?.color);
    expect(colors.map((color) => color === "#ffffff")).toEqual([false, false, false, false, true]);
  });

  it("どの段階でも、名前と状態のアイコンが見分けられる", () => {
    for (let stars = 1; stars <= MAX_STARS; stars += 1) {
      const style = starStyle(stars);
      if (style === undefined) {
        throw new Error(`スター ${stars} の色がありません`);
      }
      expect(contrast(style.color, style.background)).toBeGreaterThanOrEqual(READABLE_RATIO);
      const own = [4, 5, 6, 7].map((sortOrder) => ({ id: "own", sortOrder }));
      for (const item of [...BUILT_IN_STATUSES, ...own]) {
        expect(contrast(iconColorOn(statusColor(item), stars), style.background)).toBeGreaterThanOrEqual(READABLE_RATIO);
      }
    }
  });
});
