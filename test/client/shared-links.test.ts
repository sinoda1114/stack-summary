import { describe, expect, it } from "vitest";
import { sharedLinks } from "../../src/client/shared-links";
import type { RelationNode } from "../../src/shared/relations";

function tech(id: string, tags: string[], subcategory?: string): RelationNode {
  return {
    id,
    name: id,
    status: "unrated",
    stars: 0,
    category: null,
    subcategories: subcategory === undefined ? [] : [{ id: subcategory, name: subcategory }],
    tags,
  };
}

/** 重さを決めるための、共通点の無い技術。 */
const crowd = Array.from({ length: 90 }, (_, index) => tech(`crowd${index}`, ["OSS"]));

describe("共通点の線", () => {
  it("珍しい共通点では結び、多くの技術に付くタグだけでは結ばない", () => {
    const nodes = [tech("a", ["OSS", "Zig"]), tech("b", ["OSS", "Zig"]), tech("c", ["OSS"])];
    expect(sharedLinks(nodes, [...nodes, ...crowd])).toEqual([
      { fromId: "a", toId: "b", names: ["Zig", "OSS"] },
    ]);
  });

  it("同じ小分類も共通点に数える", () => {
    const nodes = [tech("a", [], "エディター"), tech("b", [], "エディター")];
    expect(sharedLinks(nodes, [...nodes, ...crowd])).toEqual([
      { fromId: "a", toId: "b", names: ["エディター"] },
    ]);
  });

  it("共通点が同じくらいの技術が多くても、線だらけにせず、どの技術にも線を引く", () => {
    const nodes = Array.from({ length: 12 }, (_, index) => tech(`n${index}`, ["Rust"]));
    const links = sharedLinks(nodes, [...nodes, ...crowd, ...crowd]);
    expect(links.length).toBeLessThanOrEqual(12 * 3);
    for (const { id } of nodes) {
      expect(links.filter((link) => link.fromId === id || link.toId === id).length).toBeGreaterThanOrEqual(3);
    }
  });

  it("出ていない技術とは結ばず、重さは絞り込みで変わらない", () => {
    const nodes = [tech("a", ["Zig"]), tech("b", ["Zig"]), tech("c", ["Zig"])];
    expect(sharedLinks(nodes.slice(0, 2), [...nodes, ...crowd])).toEqual([
      { fromId: "a", toId: "b", names: ["Zig"] },
    ]);
  });
});
