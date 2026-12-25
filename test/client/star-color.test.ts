import { describe, expect, it } from "vitest";
import { TECH_STATUSES } from "../../src/shared/labels";
import { MAX_STARS } from "../../src/shared/marks";
import { contrast, READABLE_RATIO, STAR_BACKGROUNDS, starStyle, statusTextColor } from "../../src/client/starColor";

describe("スターの色", () => {
  it("明暗の比は、黒と白で 21、同じ色で 1 になる", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("#7a52d6", "#7a52d6")).toBe(1);
  });

  it("5 段階あり、増えるほど濃い", () => {
    expect(STAR_BACKGROUNDS).toHaveLength(MAX_STARS);
    const depth = STAR_BACKGROUNDS.map((background) => contrast(background, "#ffffff"));
    expect(depth).toEqual([...depth].sort((left, right) => left - right));
    expect(starStyle(0)).toBeUndefined();
  });

  it("どの段階でも、名前と状態の文字が読める", () => {
    for (let stars = 1; stars <= MAX_STARS; stars += 1) {
      const style = starStyle(stars);
      if (style === undefined) {
        throw new Error(`スター ${stars} の色がありません`);
      }
      expect(contrast(style.color, style.background)).toBeGreaterThanOrEqual(READABLE_RATIO);
      for (const status of TECH_STATUSES) {
        expect(contrast(statusTextColor(status, stars), style.background)).toBeGreaterThanOrEqual(READABLE_RATIO);
      }
    }
  });
});
