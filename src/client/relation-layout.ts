import type { RelationKind } from "../shared/relations";

export type RelationNode = {
  id: string;
  name: string;
};

export type RelationEdge = {
  fromId: string;
  toId: string;
  kind: RelationKind;
};

export type PlacedNode = {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PlacedEdge = {
  fromId: string;
  toId: string;
  kind: RelationKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
};

export type RelationLayout = {
  width: number;
  height: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
};

const NODE_HEIGHT = 36;
const TEXT_PAD_X = 16;
const LATIN_WIDTH = 9;
const WIDE_WIDTH = 14;
const NODE_GAP = 16;
const RANK_GAP = 44;
const MARGIN = 8;
const HORIZONTAL_MIN_WIDTH = 560;

export function layoutRelations(
  nodes: RelationNode[],
  edges: RelationEdge[],
  containerWidth: number,
): RelationLayout {
  if (nodes.length === 0) {
    return { width: Math.max(containerWidth, 0), height: 0, nodes: [], edges: [] };
  }
  const ranks = groupByRank(nodes, edges);
  const horizontal = placeHorizontal(alignRanks(ranks, edges));
  const placed =
    containerWidth >= HORIZONTAL_MIN_WIDTH && horizontal.width <= containerWidth
      ? horizontal
      : placeVertical(nodes, edges, ranks, containerWidth);
  const byId = new Map(placed.nodes.map((node) => [node.id, node]));
  const placedEdges: PlacedEdge[] = [];
  for (const edge of edges) {
    const from = byId.get(edge.fromId);
    const to = byId.get(edge.toId);
    if (from === undefined || to === undefined || from.id === to.id) {
      continue;
    }
    const start = borderPoint(from, center(to));
    const end = borderPoint(to, center(from));
    placedEdges.push({
      fromId: edge.fromId,
      toId: edge.toId,
      kind: edge.kind,
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      labelX: (start.x + end.x) / 2,
      labelY: (start.y + end.y) / 2,
    });
  }
  return {
    width: Math.max(containerWidth, placed.width),
    height: placed.height,
    nodes: placed.nodes,
    edges: placedEdges,
  };
}

function groupByRank(nodes: RelationNode[], edges: RelationEdge[]): RelationNode[][] {
  const known = new Set(nodes.map((node) => node.id));
  const incoming = new Map<string, string[]>();
  for (const node of nodes) {
    incoming.set(node.id, []);
  }
  for (const edge of edges) {
    const parents = incoming.get(edge.toId);
    if (parents !== undefined && known.has(edge.fromId)) {
      parents.push(edge.fromId);
    }
  }
  const rank = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (id: string): number => {
    const knownRank = rank.get(id);
    if (knownRank !== undefined) {
      return knownRank;
    }
    if (visiting.has(id)) {
      return 0;
    }
    visiting.add(id);
    let best = 0;
    for (const parent of incoming.get(id) ?? []) {
      best = Math.max(best, visit(parent) + 1);
    }
    visiting.delete(id);
    rank.set(id, best);
    return best;
  };
  for (const node of nodes) {
    visit(node.id);
  }
  const grouped = new Map<number, RelationNode[]>();
  const ordered = [...nodes].sort((left, right) => {
    const byName = left.name.localeCompare(right.name, "ja");
    return byName === 0 ? left.id.localeCompare(right.id) : byName;
  });
  for (const node of ordered) {
    const level = rank.get(node.id) ?? 0;
    const list = grouped.get(level);
    if (list === undefined) {
      grouped.set(level, [node]);
    } else {
      list.push(node);
    }
  }
  return [...grouped.keys()]
    .sort((left, right) => left - right)
    .map((level) => grouped.get(level) ?? []);
}

function alignRanks(ranks: RelationNode[][], edges: RelationEdge[]): RelationNode[][] {
  const incoming = new Map<string, string[]>();
  for (const edge of edges) {
    const parents = incoming.get(edge.toId) ?? [];
    parents.push(edge.fromId);
    incoming.set(edge.toId, parents);
  }
  const aligned: RelationNode[][] = [];
  for (const rank of ranks) {
    const previous = aligned.at(-1);
    if (previous === undefined) {
      aligned.push(rank);
      continue;
    }
    const index = new Map(previous.map((node, position) => [node.id, position]));
    aligned.push(
      [...rank].sort((left, right) => {
        const leftScore = parentScore(left.id, index, incoming);
        const rightScore = parentScore(right.id, index, incoming);
        if (leftScore !== rightScore) {
          return leftScore < rightScore ? -1 : 1;
        }
        const byName = left.name.localeCompare(right.name, "ja");
        return byName === 0 ? left.id.localeCompare(right.id) : byName;
      }),
    );
  }
  return aligned;
}

function parentScore(
  id: string,
  index: Map<string, number>,
  incoming: Map<string, string[]>,
): number {
  const parents = incoming.get(id) ?? [];
  let total = 0;
  let count = 0;
  for (const parent of parents) {
    const position = index.get(parent);
    if (position === undefined) {
      continue;
    }
    total += position;
    count += 1;
  }
  return count === 0 ? Number.POSITIVE_INFINITY : total / count;
}

function placeHorizontal(ranks: RelationNode[][]): { nodes: PlacedNode[]; width: number; height: number } {
  const nodes: PlacedNode[] = [];
  let x = MARGIN;
  let height = MARGIN * 2;
  for (const rank of ranks) {
    const columnWidth = widest(rank);
    let y = MARGIN;
    for (const node of rank) {
      const width = textWidth(node.name);
      nodes.push({
        id: node.id,
        name: node.name,
        x: x + (columnWidth - width) / 2,
        y,
        width,
        height: NODE_HEIGHT,
      });
      y += NODE_HEIGHT + NODE_GAP;
    }
    height = Math.max(height, y - NODE_GAP + MARGIN);
    x += columnWidth + RANK_GAP;
  }
  return { nodes, width: x - RANK_GAP + MARGIN, height };
}

function placeVertical(
  nodes: RelationNode[],
  edges: RelationEdge[],
  ranks: RelationNode[][],
  containerWidth: number,
): { nodes: PlacedNode[]; width: number; height: number } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const rank = new Map<string, number>();
  for (const [level, row] of ranks.entries()) {
    for (const node of row) {
      rank.set(node.id, level);
    }
  }
  const placed = new Map<string, PlacedNode>();
  const boxes: PlacedNode[] = [];
  let y = MARGIN;
  const ordered = [...edges].sort((left, right) => {
    const bySource = (rank.get(left.fromId) ?? 0) - (rank.get(right.fromId) ?? 0);
    if (bySource !== 0) {
      return bySource;
    }
    const byTarget = (rank.get(left.toId) ?? 0) - (rank.get(right.toId) ?? 0);
    if (byTarget !== 0) {
      return byTarget;
    }
    return compareEdges(left, right, byId);
  });
  const groups: RelationEdge[][] = [];
  for (const edge of ordered) {
    const last = groups.at(-1);
    const head = last?.at(0);
    if (last !== undefined && head !== undefined && head.fromId === edge.fromId) {
      last.push(edge);
    } else {
      groups.push([edge]);
    }
  }
  const limit = containerWidth - MARGIN;
  for (const group of groups) {
    const from = byId.get(group[0]?.fromId ?? "");
    if (from !== undefined && !placed.has(from.id)) {
      putVertical(from, MARGIN, y, placed, boxes);
      y += NODE_HEIGHT + RANK_GAP;
    }
    const source = from === undefined ? undefined : placed.get(from.id);
    let rowY = source === undefined ? y : Math.max(y, source.y + source.height + RANK_GAP);
    let x = MARGIN;
    for (const edge of group) {
      const to = byId.get(edge.toId);
      if (to === undefined || placed.has(to.id)) {
        continue;
      }
      const nodeWidth = textWidth(to.name);
      if (x > MARGIN && x + nodeWidth > limit) {
        rowY += NODE_HEIGHT + NODE_GAP;
        x = MARGIN;
      }
      putVertical(to, x, rowY, placed, boxes);
      x += nodeWidth + NODE_GAP;
      y = rowY + NODE_HEIGHT + NODE_GAP;
    }
  }
  const rest = [...nodes].sort((left, right) => left.name.localeCompare(right.name, "ja"));
  for (const node of rest) {
    if (placed.has(node.id)) {
      continue;
    }
    putVertical(node, MARGIN, y, placed, boxes);
    y += NODE_HEIGHT + NODE_GAP;
  }
  let width = MARGIN * 2;
  let height = MARGIN;
  for (const box of boxes) {
    width = Math.max(width, box.x + box.width + MARGIN);
    height = Math.max(height, box.y + box.height + MARGIN);
  }
  return { nodes: boxes, width, height };
}

function putVertical(
  node: RelationNode,
  x: number,
  y: number,
  placed: Map<string, PlacedNode>,
  boxes: PlacedNode[],
): void {
  const box: PlacedNode = {
    id: node.id,
    name: node.name,
    x,
    y,
    width: textWidth(node.name),
    height: NODE_HEIGHT,
  };
  placed.set(node.id, box);
  boxes.push(box);
}

function compareEdges(
  left: RelationEdge,
  right: RelationEdge,
  byId: Map<string, RelationNode>,
): number {
  const byFrom = nameOf(byId, left.fromId).localeCompare(nameOf(byId, right.fromId), "ja");
  if (byFrom !== 0) {
    return byFrom;
  }
  return nameOf(byId, left.toId).localeCompare(nameOf(byId, right.toId), "ja");
}

function nameOf(byId: Map<string, RelationNode>, id: string): string {
  return byId.get(id)?.name ?? id;
}

function widest(rank: RelationNode[]): number {
  let width = 0;
  for (const node of rank) {
    width = Math.max(width, textWidth(node.name));
  }
  return width;
}

function textWidth(name: string): number {
  let width = TEXT_PAD_X * 2;
  for (const char of name) {
    const code = char.codePointAt(0);
    width += code !== undefined && code > 0xff ? WIDE_WIDTH : LATIN_WIDTH;
  }
  return width;
}

function center(box: PlacedNode): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function borderPoint(box: PlacedNode, toward: { x: number; y: number }): { x: number; y: number } {
  const origin = center(box);
  const dx = toward.x - origin.x;
  const dy = toward.y - origin.y;
  if (dx === 0 && dy === 0) {
    return origin;
  }
  const scaleX = dx === 0 ? Number.POSITIVE_INFINITY : box.width / 2 / Math.abs(dx);
  const scaleY = dy === 0 ? Number.POSITIVE_INFINITY : box.height / 2 / Math.abs(dy);
  return { x: origin.x + dx * Math.min(scaleX, scaleY), y: origin.y + dy * Math.min(scaleX, scaleY) };
}
