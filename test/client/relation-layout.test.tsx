import { describe, expect, it } from "vitest";
import {
  layoutRelations,
  type PlacedNode,
  type RelationLayout,
} from "../../src/client/relation-layout";
import type { RelationKind } from "../../src/shared/relations";

const pairs = [
  { id: "hono", name: "Hono" },
  { id: "workers", name: "Cloudflare Workers" },
  { id: "next", name: "Next.js" },
  { id: "react", name: "React" },
  { id: "turso", name: "Turso" },
  { id: "sqlite", name: "SQLite" },
];

const pairEdges: { fromId: string; toId: string; kind: RelationKind }[] = [
  { fromId: "hono", toId: "workers", kind: "runs_on" },
  { fromId: "next", toId: "react", kind: "depends_on" },
  { fromId: "turso", toId: "sqlite", kind: "related" },
];

describe("関係の配置", () => {
  it("広い幅では矢印の先が元より右にあり、3種の kind を残す", () => {
    const layout = layoutRelations(pairs, pairEdges, 900);
    expect(layout.width).toBeLessThanOrEqual(900);
    expect(layout.edges.map((edge) => edge.kind).sort()).toEqual([
      "depends_on",
      "related",
      "runs_on",
    ]);
    for (const edge of pairEdges) {
      const from = placed(layout, edge.fromId);
      const to = placed(layout, edge.toId);
      expect(to.x).toBeGreaterThan(from.x + from.width);
    }
    expectNoOverlap(layout.nodes);
  });

  it("狭い幅では矢印の先が元より下にあり、ノードは幅に収まる", () => {
    const layout = layoutRelations(pairs, pairEdges, 320);
    expect(layout.width).toBeLessThanOrEqual(320);
    for (const node of layout.nodes) {
      expect(node.x).toBeGreaterThanOrEqual(0);
      expect(node.x + node.width).toBeLessThanOrEqual(320);
    }
    for (const edge of pairEdges) {
      const from = placed(layout, edge.fromId);
      const to = placed(layout, edge.toId);
      expect(to.y).toBeGreaterThan(from.y + from.height);
    }
    expectNoOverlap(layout.nodes);
    expect(edgeHitsForeignNode(layout)).toBe(false);
  });

  it("段が続く関係も狭い幅では下へ、広い幅では右へ進む", () => {
    const chain = [
      { id: "a", name: "Hono" },
      { id: "b", name: "Workers" },
      { id: "c", name: "D1" },
      { id: "d", name: "SQLite" },
    ];
    const links: { fromId: string; toId: string; kind: RelationKind }[] = [
      { fromId: "a", toId: "b", kind: "runs_on" },
      { fromId: "b", toId: "c", kind: "depends_on" },
      { fromId: "c", toId: "d", kind: "related" },
    ];
    const narrow = layoutRelations(chain, links, 320);
    expect(narrow.width).toBeLessThanOrEqual(320);
    expectForward(narrow, links, "y");
    const wide = layoutRelations(chain, links, 900);
    expect(wide.width).toBeLessThanOrEqual(900);
    expectForward(wide, links, "x");
  });

  it("同じ技術から複数の矢印が出ても、他のノードを横切らない", () => {
    const layout = layoutRelations(
      [
        { id: "hono", name: "Hono" },
        { id: "workers", name: "Cloudflare Workers" },
        { id: "react", name: "React" },
      ],
      [
        { fromId: "hono", toId: "workers", kind: "runs_on" },
        { fromId: "hono", toId: "react", kind: "depends_on" },
      ],
      320,
    );
    expect(layout.width).toBeLessThanOrEqual(320);
    const hono = placed(layout, "hono");
    expect(placed(layout, "workers").y).toBeGreaterThan(hono.y + hono.height);
    expect(placed(layout, "react").y).toBeGreaterThan(hono.y + hono.height);
    expectNoOverlap(layout.nodes);
    expect(edgeHitsForeignNode(layout)).toBe(false);
  });

  it("循環しても両方のノードと矢印を幅の中に置く", () => {
    const layout = layoutRelations(
      [
        { id: "a", name: "Hono" },
        { id: "b", name: "React" },
      ],
      [
        { fromId: "a", toId: "b", kind: "related" },
        { fromId: "b", toId: "a", kind: "depends_on" },
      ],
      320,
    );
    expect(layout.nodes).toHaveLength(2);
    expect(layout.edges).toHaveLength(2);
    for (const node of layout.nodes) {
      expect(node.x + node.width).toBeLessThanOrEqual(320);
    }
    expectNoOverlap(layout.nodes);
  });
});

function placed(layout: RelationLayout, id: string): PlacedNode {
  const node = layout.nodes.find((item) => item.id === id);
  if (node === undefined) {
    throw new Error(`ノードがありません: ${id}`);
  }
  return node;
}

function expectForward(
  layout: RelationLayout,
  links: { fromId: string; toId: string }[],
  axis: "x" | "y",
): void {
  for (const link of links) {
    const from = placed(layout, link.fromId);
    const to = placed(layout, link.toId);
    const fromEnd = axis === "x" ? from.x + from.width : from.y + from.height;
    const toStart = axis === "x" ? to.x : to.y;
    expect(toStart).toBeGreaterThan(fromEnd);
  }
}

function edgeHitsForeignNode(layout: RelationLayout): boolean {
  for (const edge of layout.edges) {
    for (const node of layout.nodes) {
      if (node.id === edge.fromId || node.id === edge.toId) {
        continue;
      }
      if (segmentHitsBox(edge, node)) {
        return true;
      }
    }
  }
  return false;
}

function segmentHitsBox(
  edge: { x1: number; y1: number; x2: number; y2: number },
  box: PlacedNode,
): boolean {
  const steps = 12;
  for (let step = 1; step < steps; step += 1) {
    const t = step / steps;
    const x = edge.x1 + (edge.x2 - edge.x1) * t;
    const y = edge.y1 + (edge.y2 - edge.y1) * t;
    const inside =
      x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
    if (inside) {
      return true;
    }
  }
  return false;
}

function expectNoOverlap(nodes: PlacedNode[]): void {
  for (const left of nodes) {
    for (const right of nodes) {
      if (left.id >= right.id) {
        continue;
      }
      const separated =
        left.x + left.width <= right.x ||
        right.x + right.width <= left.x ||
        left.y + left.height <= right.y ||
        right.y + right.height <= left.y;
      expect(separated).toBe(true);
    }
  }
}
