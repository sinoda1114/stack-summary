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
    expect(labelHitsNode(layout)).toBe(false);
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

  it("3件が同じ技術へ向かっても、線とラベルは他のノードに乗らない", () => {
    const layout = layoutRelations(
      [
        { id: "astro", name: "Astro" },
        { id: "next", name: "Next.js" },
        { id: "remix", name: "Remix" },
        { id: "react", name: "React" },
      ],
      [
        { fromId: "astro", toId: "react", kind: "depends_on" },
        { fromId: "next", toId: "react", kind: "depends_on" },
        { fromId: "remix", toId: "react", kind: "depends_on" },
      ],
      320,
    );
    expect(layout.width).toBeLessThanOrEqual(320);
    const react = placed(layout, "react");
    for (const id of ["astro", "next", "remix"]) {
      const source = placed(layout, id);
      expect(react.y).toBeGreaterThan(source.y + source.height);
    }
    expect(edgeHitsForeignNode(layout)).toBe(false);
    expect(labelHitsNode(layout)).toBe(false);
    expect(labelsOverlap(layout)).toBe(false);
    expect(labelLeavesOwnEdge(layout)).toBe(false);
    expect(labelHitByOtherEdge(layout)).toBe(false);
  });

  it("幅240で枠の外に出た迂回のラベルは、矢印に付きノードに乗らない", () => {
    const layout = layoutRelations(
      [
        { id: "workers", name: "Cloudflare Workers" },
        { id: "query", name: "TanStack Query" },
        { id: "objects", name: "Durable Objects" },
      ],
      [
        { fromId: "workers", toId: "query", kind: "runs_on" },
        { fromId: "query", toId: "objects", kind: "related" },
        { fromId: "workers", toId: "objects", kind: "depends_on" },
      ],
      240,
    );
    expect(labelLeavesOwnEdge(layout)).toBe(false);
    expect(labelHitsNode(layout)).toBe(false);
  });

  it("幅297で迂回した矢印のラベルは自分の線に付き、別の矢印に乗らない", () => {
    const layout = layoutRelations(
      [
        { id: "astro", name: "Astro" },
        { id: "aws", name: "AWS SDK" },
        { id: "workers", name: "Cloudflare Workers" },
      ],
      [
        { fromId: "astro", toId: "aws", kind: "depends_on" },
        { fromId: "astro", toId: "workers", kind: "runs_on" },
      ],
      297,
    );
    expect(labelsOverlap(layout)).toBe(false);
    expect(labelLeavesOwnEdge(layout)).toBe(false);
    expect(labelHitByOtherEdge(layout)).toBe(false);
  });

  it("幅900で近い矢印のラベルは重ならず、それぞれ自分の矢印に付く", () => {
    const layout = layoutRelations(
      [
        { id: "astro", name: "Astro" },
        { id: "bun", name: "Bun" },
        { id: "d1", name: "D1" },
        { id: "workers", name: "Cloudflare Workers" },
      ],
      [
        { fromId: "astro", toId: "bun", kind: "depends_on" },
        { fromId: "astro", toId: "d1", kind: "runs_on" },
        { fromId: "workers", toId: "d1", kind: "related" },
      ],
      900,
    );
    expect(labelsOverlap(layout)).toBe(false);
    expect(labelLeavesOwnEdge(layout)).toBe(false);
    expect(labelHitByOtherEdge(layout)).toBe(false);
  });

  it("幅640で同じ技術から出るラベルは重ならず、自分の矢印に付く", () => {
    const layout = layoutRelations(
      [
        { id: "d1", name: "D1" },
        { id: "bun", name: "Bun" },
        { id: "zod", name: "Zod" },
        { id: "turso", name: "Turso" },
      ],
      [
        { fromId: "d1", toId: "bun", kind: "runs_on" },
        { fromId: "d1", toId: "zod", kind: "related" },
        { fromId: "d1", toId: "turso", kind: "depends_on" },
      ],
      640,
    );
    expect(labelsOverlap(layout)).toBe(false);
    expect(labelLeavesOwnEdge(layout)).toBe(false);
  });

  it("段を飛ばす矢印は途中のノードに乗らない", () => {
    const layout = layoutRelations(
      [
        { id: "hono", name: "Hono" },
        { id: "react", name: "React" },
        { id: "workers", name: "Cloudflare Workers" },
      ],
      [
        { fromId: "hono", toId: "react", kind: "depends_on" },
        { fromId: "react", toId: "workers", kind: "runs_on" },
        { fromId: "hono", toId: "workers", kind: "related" },
      ],
      900,
    );
    expect(layout.width).toBeLessThanOrEqual(900);
    expect(edgeHitsForeignNode(layout)).toBe(false);
    expect(labelHitsNode(layout)).toBe(false);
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

  it("共有の先より手前にある技術は、その先より上に置く", () => {
    const layout = layoutRelations(
      [
        { id: "hono", name: "Hono" },
        { id: "workers", name: "Workers" },
        { id: "cf", name: "Cloudflare" },
        { id: "next", name: "Next.js" },
      ],
      [
        { fromId: "hono", toId: "workers", kind: "runs_on" },
        { fromId: "workers", toId: "cf", kind: "depends_on" },
        { fromId: "next", toId: "cf", kind: "related" },
      ],
      320,
    );
    expect(layout.width).toBeLessThanOrEqual(320);
    const hono = placed(layout, "hono");
    const workers = placed(layout, "workers");
    const cloudflare = placed(layout, "cf");
    expect(workers.y).toBeGreaterThan(hono.y + hono.height);
    expect(cloudflare.y).toBeGreaterThan(workers.y + workers.height);
    expect(cloudflare.y).toBeGreaterThan(placed(layout, "next").y + placed(layout, "next").height);
    expect(edgeHitsForeignNode(layout)).toBe(false);
    expect(labelHitsNode(layout)).toBe(false);
  });

  it("同じ段をつなぐ矢印は隣のノードに乗らない", () => {
    const layout = layoutRelations(
      [
        { id: "zod", name: "Zod" },
        { id: "kv", name: "KV" },
        { id: "r2", name: "R2" },
        { id: "durable", name: "Durable Objects" },
      ],
      [
        { fromId: "zod", toId: "durable", kind: "depends_on" },
        { fromId: "kv", toId: "durable", kind: "depends_on" },
        { fromId: "r2", toId: "durable", kind: "depends_on" },
        { fromId: "zod", toId: "kv", kind: "related" },
      ],
      320,
    );
    expect(layout.width).toBeLessThanOrEqual(320);
    expect(edgeHitsForeignNode(layout)).toBe(false);
    expect(labelHitsNode(layout)).toBe(false);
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
    for (let index = 1; index < edge.points.length; index += 1) {
      const from = edge.points[index - 1];
      const to = edge.points[index];
      if (from === undefined || to === undefined) {
        continue;
      }
      for (let step = 1; step < 24; step += 1) {
        const t = step / 24;
        const x = from.x + (to.x - from.x) * t;
        const y = from.y + (to.y - from.y) * t;
        for (const node of layout.nodes) {
          if (node.id === edge.fromId || node.id === edge.toId) {
            continue;
          }
          const inside =
            x >= node.x &&
            x <= node.x + node.width &&
            y >= node.y &&
            y <= node.y + node.height;
          if (inside) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

function labelLeavesOwnEdge(layout: RelationLayout): boolean {
  return layout.edges.some(
    (edge) => distanceToPolyline({ x: edge.labelX, y: edge.labelY }, edge.points) > 12,
  );
}

function labelHitByOtherEdge(layout: RelationLayout): boolean {
  for (const edge of layout.edges) {
    const box = {
      x: edge.labelX - (edge.kind.length * 7) / 2,
      y: edge.labelY - 8,
      width: edge.kind.length * 7,
      height: 16,
    };
    for (const other of layout.edges) {
      if (other === edge) {
        continue;
      }
      if (polylineHitsBox(other.points, box)) {
        return true;
      }
    }
  }
  return false;
}

function distanceToPolyline(
  point: { x: number; y: number },
  points: { x: number; y: number }[],
): number {
  let best = Number.POSITIVE_INFINITY;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    if (from === undefined || to === undefined) {
      continue;
    }
    best = Math.min(best, distanceToSegment(point, from, to));
  }
  return best;
}

function distanceToSegment(
  point: { x: number; y: number },
  from: { x: number; y: number },
  to: { x: number; y: number },
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  if (length === 0) {
    return Math.hypot(point.x - from.x, point.y - from.y);
  }
  const ratio = ((point.x - from.x) * dx + (point.y - from.y) * dy) / length;
  const t = Math.min(1, Math.max(0, ratio));
  return Math.hypot(point.x - (from.x + dx * t), point.y - (from.y + dy * t));
}

function polylineHitsBox(
  points: { x: number; y: number }[],
  box: { x: number; y: number; width: number; height: number },
): boolean {
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    if (from === undefined || to === undefined) {
      continue;
    }
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(2, Math.ceil(length / 4));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      const inside = x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
      if (inside) {
        return true;
      }
    }
  }
  return false;
}

function labelsOverlap(layout: RelationLayout): boolean {
  const boxes = layout.edges.map((edge) => ({
    x: edge.labelX - (edge.kind.length * 7) / 2,
    y: edge.labelY - 8,
    width: edge.kind.length * 7,
    height: 16,
  }));
  for (const left of boxes) {
    for (const right of boxes) {
      if (left === right) {
        continue;
      }
      const hits =
        left.x < right.x + right.width &&
        right.x < left.x + left.width &&
        left.y < right.y + right.height &&
        right.y < left.y + left.height;
      if (hits) {
        return true;
      }
    }
  }
  return false;
}

function labelHitsNode(layout: RelationLayout): boolean {
  for (const edge of layout.edges) {
    const box = {
      x: edge.labelX - (edge.kind.length * 7) / 2,
      y: edge.labelY - 8,
      width: edge.kind.length * 7,
      height: 16,
    };
    for (const node of layout.nodes) {
      const hits =
        box.x < node.x + node.width &&
        node.x < box.x + box.width &&
        box.y < node.y + node.height &&
        node.y < box.y + box.height;
      if (hits) {
        return true;
      }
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
