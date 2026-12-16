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
  points: { x: number; y: number }[];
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
const RANK_GAP = 96;
const MARGIN = 8;
const GUTTER = 28;
const HORIZONTAL_MIN_WIDTH = 560;
const LABEL_HEIGHT = 16;

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };
type Axis = "x" | "y";

export function layoutRelations(
  nodes: RelationNode[],
  edges: RelationEdge[],
  containerWidth: number,
): RelationLayout {
  if (nodes.length === 0) {
    return { width: Math.max(containerWidth, 0), height: 0, nodes: [], edges: [] };
  }
  const ranks = alignRanks(groupByRank(nodes, edges), edges);
  const columns = placeColumns(ranks);
  const axis: Axis =
    containerWidth >= HORIZONTAL_MIN_WIDTH && columns.width <= containerWidth ? "x" : "y";
  const placed = axis === "x" ? columns : placeBands(nodes, edges, ranks, containerWidth);
  const placedEdges = routeEdges(placed.nodes, edges, axis, containerWidth);
  const shifted = shiftIntoView(placed.nodes, placedEdges);
  return {
    nodes: shifted.nodes,
    edges: shifted.edges,
    ...bounds(shifted.nodes, shifted.edges, containerWidth),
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
  const ordered = [...nodes].sort((left, right) => compareName(left, right));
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
        return compareName(left, right);
      }),
    );
  }
  return aligned;
}

function parentScore(id: string, index: Map<string, number>, incoming: Map<string, string[]>): number {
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

function placeColumns(ranks: RelationNode[][]): { nodes: PlacedNode[]; width: number; height: number } {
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
  return { nodes, width: ranks.length === 0 ? MARGIN * 2 : x - RANK_GAP + MARGIN, height };
}

function placeBands(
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
    const fromName = byId.get(left.fromId);
    const fromOther = byId.get(right.fromId);
    const byFrom = fromName === undefined || fromOther === undefined ? 0 : compareName(fromName, fromOther);
    if (byFrom !== 0) {
      return byFrom;
    }
    const toName = byId.get(left.toId);
    const toOther = byId.get(right.toId);
    return toName === undefined || toOther === undefined ? 0 : compareName(toName, toOther);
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
  const limit = containerWidth - GUTTER;
  const incoming = new Map<string, RelationNode[]>();
  for (const edge of edges) {
    const source = byId.get(edge.fromId);
    const list = incoming.get(edge.toId);
    if (source === undefined) {
      continue;
    }
    if (list === undefined) {
      incoming.set(edge.toId, [source]);
    } else if (!list.some((item) => item.id === source.id)) {
      list.push(source);
    }
  }
  const shared = [...nodes]
    .filter((node) => (incoming.get(node.id)?.length ?? 0) > 1)
    .sort((left, right) => {
      const byRank = (rank.get(left.id) ?? 0) - (rank.get(right.id) ?? 0);
      return byRank === 0 ? compareName(left, right) : byRank;
    });
  for (const target of shared) {
    const sources = [...(incoming.get(target.id) ?? [])].sort(compareName);
    const visiting = new Set<string>();
    for (const source of sources) {
      for (const parent of incoming.get(source.id) ?? []) {
        y = placeChain(parent, incoming, placed, boxes, visiting, y);
      }
    }
    const lastRow = placeRow(sources, y, limit, placed, boxes);
    const targetY = lastRow + NODE_HEIGHT + RANK_GAP;
    if (!placed.has(target.id)) {
      putBox(target, MARGIN, targetY, placed, boxes);
    }
    y = targetY + NODE_HEIGHT + NODE_GAP;
  }
  for (const group of groups) {
    const from = byId.get(group[0]?.fromId ?? "");
    if (from !== undefined && !placed.has(from.id)) {
      putBox(from, MARGIN, y, placed, boxes);
      y += NODE_HEIGHT + RANK_GAP;
    }
    const source = from === undefined ? undefined : placed.get(from.id);
    let rowY = source === undefined ? y : Math.max(y, source.y + NODE_HEIGHT + RANK_GAP);
    let x = MARGIN;
    for (const edge of group) {
      const to = byId.get(edge.toId);
      if (to === undefined || placed.has(to.id)) {
        continue;
      }
      const width = textWidth(to.name);
      if (x > MARGIN && x + width > limit) {
        rowY += NODE_HEIGHT + NODE_GAP;
        x = MARGIN;
      }
      putBox(to, x, rowY, placed, boxes);
      x += width + NODE_GAP;
      y = rowY + NODE_HEIGHT + NODE_GAP;
    }
  }
  for (const node of [...nodes].sort(compareName)) {
    if (placed.has(node.id)) {
      continue;
    }
    putBox(node, MARGIN, y, placed, boxes);
    y += NODE_HEIGHT + NODE_GAP;
  }
  return { nodes: boxes, ...sizeOf(boxes) };
}

function placeChain(
  node: RelationNode,
  incoming: Map<string, RelationNode[]>,
  placed: Map<string, PlacedNode>,
  boxes: PlacedNode[],
  visiting: Set<string>,
  y: number,
): number {
  if (placed.has(node.id) || visiting.has(node.id)) {
    return y;
  }
  visiting.add(node.id);
  let next = y;
  for (const parent of incoming.get(node.id) ?? []) {
    next = placeChain(parent, incoming, placed, boxes, visiting, next);
  }
  putBox(node, MARGIN, next, placed, boxes);
  visiting.delete(node.id);
  return next + NODE_HEIGHT + RANK_GAP;
}

function placeRow(
  items: RelationNode[],
  y: number,
  limit: number,
  placed: Map<string, PlacedNode>,
  boxes: PlacedNode[],
): number {
  let x = MARGIN;
  let rowY = y;
  for (const node of items) {
    if (placed.has(node.id)) {
      continue;
    }
    const width = textWidth(node.name);
    if (x > MARGIN && x + width > limit) {
      rowY += NODE_HEIGHT + NODE_GAP;
      x = MARGIN;
    }
    putBox(node, x, rowY, placed, boxes);
    x += width + NODE_GAP;
  }
  return rowY;
}

function putBox(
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

function routeEdges(
  nodes: PlacedNode[],
  edges: RelationEdge[],
  axis: Axis,
  containerWidth: number,
): PlacedEdge[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const pending: { edge: RelationEdge; points: Point[] }[] = [];
  for (const edge of edges) {
    const from = byId.get(edge.fromId);
    const to = byId.get(edge.toId);
    if (from === undefined || to === undefined || from.id === to.id) {
      continue;
    }
    const start = borderPoint(from, center(to));
    const end = borderPoint(to, center(from));
    pending.push({ edge, points: openPath(from, to, start, end, nodes, axis) });
  }
  const taken: Box[] = [];
  const routed: PlacedEdge[] = [];
  for (const item of pending) {
    const foreign = pending.filter((other) => other !== item).map((other) => other.points);
    const label = labelPoint(item.points, item.edge.kind, nodes, containerWidth, taken, foreign);
    taken.push(labelBox(label, item.edge.kind));
    routed.push({
      fromId: item.edge.fromId,
      toId: item.edge.toId,
      kind: item.edge.kind,
      points: item.points,
      labelX: label.x,
      labelY: label.y,
    });
  }
  return routed;
}

function openPath(
  from: PlacedNode,
  to: PlacedNode,
  start: Point,
  end: Point,
  nodes: PlacedNode[],
  axis: Axis,
): Point[] {
  const straight = [start, end];
  if (!pathHits(straight, nodes, from.id, to.id)) {
    return straight;
  }
  const channels = axis === "y" ? sideChannels(nodes) : levelChannels(nodes);
  for (const channel of channels) {
    const path =
      axis === "y"
        ? aroundSide(from, to, start, end, channel)
        : aroundLevel(from, to, start, end, channel, nodes);
    if (!pathHits(path, nodes, from.id, to.id)) {
      return path;
    }
  }
  const outer = channels[0] ?? MARGIN;
  return axis === "y"
    ? aroundSide(from, to, start, end, outer)
    : aroundLevel(from, to, start, end, outer, nodes);
}

function sideChannels(nodes: PlacedNode[]): number[] {
  let left = MARGIN;
  let right = MARGIN;
  for (const node of nodes) {
    left = Math.min(left, node.x);
    right = Math.max(right, node.x + node.width);
  }
  return [right + NODE_GAP, left - NODE_GAP];
}

function levelChannels(nodes: PlacedNode[]): number[] {
  let top = MARGIN;
  let bottom = MARGIN;
  for (const node of nodes) {
    top = Math.min(top, node.y);
    bottom = Math.max(bottom, node.y + node.height);
  }
  return [bottom + NODE_GAP, top - NODE_GAP];
}

function aroundSide(from: PlacedNode, to: PlacedNode, start: Point, end: Point, channel: number): Point[] {
  const down = end.y >= start.y;
  const exitY = down ? from.y + from.height + 4 : from.y - 4;
  const approachY = down ? to.y - 4 : to.y + to.height + 4;
  return [
    start,
    { x: start.x, y: exitY },
    { x: channel, y: exitY },
    { x: channel, y: approachY },
    { x: end.x, y: approachY },
    end,
  ];
}

function aroundLevel(
  from: PlacedNode,
  to: PlacedNode,
  start: Point,
  end: Point,
  channel: number,
  nodes: PlacedNode[],
): Point[] {
  const right = end.x >= start.x;
  const exitX = clearX(
    right ? from.x + from.width + 4 : from.x - 4,
    start.y,
    channel,
    nodes,
    from.id,
    to.id,
  );
  const approachX = clearX(
    right ? to.x - 4 : to.x + to.width + 4,
    end.y,
    channel,
    nodes,
    from.id,
    to.id,
  );
  return [
    start,
    { x: exitX, y: start.y },
    { x: exitX, y: channel },
    { x: approachX, y: channel },
    { x: approachX, y: end.y },
    end,
  ];
}

function clearX(
  x: number,
  y0: number,
  y1: number,
  nodes: PlacedNode[],
  fromId: string,
  toId: string,
): number {
  let next = x;
  for (let attempt = 0; attempt < nodes.length; attempt += 1) {
    let moved = false;
    for (const node of nodes) {
      if (node.id === fromId || node.id === toId) {
        continue;
      }
      const yMin = Math.min(y0, y1);
      const yMax = Math.max(y0, y1);
      const crosses = node.y < yMax && node.y + node.height > yMin;
      const covers = next > node.x && next < node.x + node.width;
      if (!crosses || !covers) {
        continue;
      }
      const centerX = node.x + node.width / 2;
      next = next < centerX ? node.x - 4 : node.x + node.width + 4;
      moved = true;
      break;
    }
    if (!moved) {
      return next;
    }
  }
  return next;
}

function labelPoint(
  points: Point[],
  kind: RelationKind,
  nodes: PlacedNode[],
  containerWidth: number,
  taken: Box[],
  foreign: Point[][],
): Point {
  const half = (kind.length * 7) / 2;
  const clampX = (point: Point): Point => ({
    x: Math.min(Math.max(point.x, MARGIN + half), Math.max(MARGIN + half, containerWidth - MARGIN - half)),
    y: point.y,
  });
  const segments: { from: Point; to: Point; length: number }[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    if (from === undefined || to === undefined) {
      continue;
    }
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length < 8) {
      continue;
    }
    segments.push({ from, to, length });
  }
  segments.sort((left, right) => right.length - left.length);
  for (const clearOfEdges of [true, false]) {
    for (const segment of segments) {
      const count = Math.max(2, Math.floor(segment.length / 8));
      const spots = [0.5];
      for (let step = 1; step < count; step += 1) {
        spots.push(step / count);
      }
      for (const t of spots) {
        const raw = {
          x: segment.from.x + (segment.to.x - segment.from.x) * t,
          y: segment.from.y + (segment.to.y - segment.from.y) * t,
        };
        const candidate = clampX(raw);
        const spot = Math.hypot(candidate.x - raw.x, candidate.y - raw.y) > 8 ? raw : candidate;
        if (!labelFits(spot, kind, nodes, taken)) {
          continue;
        }
        if (clearOfEdges && crossedBy(spot, kind, foreign)) {
          continue;
        }
        return spot;
      }
    }
  }
  const longest = segments[0];
  if (longest !== undefined) {
    const raw = {
      x: (longest.from.x + longest.to.x) / 2,
      y: (longest.from.y + longest.to.y) / 2,
    };
    const candidate = clampX(raw);
    return Math.hypot(candidate.x - raw.x, candidate.y - raw.y) > 8 ? raw : candidate;
  }
  return clampX(points[0] ?? { x: MARGIN + half, y: MARGIN + LABEL_HEIGHT / 2 });
}

function crossedBy(point: Point, kind: RelationKind, foreign: Point[][]): boolean {
  const box = labelBox(point, kind);
  for (const path of foreign) {
    for (let index = 1; index < path.length; index += 1) {
      const from = path[index - 1];
      const to = path[index];
      if (from === undefined || to === undefined) {
        continue;
      }
      if (segmentHitsRect(from, to, box)) {
        return true;
      }
    }
  }
  return false;
}

function labelBox(point: Point, kind: RelationKind): Box {
  const width = kind.length * 7;
  return {
    x: point.x - width / 2,
    y: point.y - LABEL_HEIGHT / 2,
    width,
    height: LABEL_HEIGHT,
  };
}

function labelFits(point: Point, kind: RelationKind, nodes: PlacedNode[], taken: Box[]): boolean {
  const box = labelBox(point, kind);
  if (box.y < MARGIN || box.x < MARGIN) {
    return false;
  }
  if (nodes.some((node) => rectsOverlap(box, node))) {
    return false;
  }
  return !taken.some((other) => rectsOverlap(box, other));
}

function pathHits(points: Point[], nodes: PlacedNode[], fromId: string, toId: string): boolean {
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    if (from === undefined || to === undefined) {
      continue;
    }
    for (const node of nodes) {
      if (node.id === fromId || node.id === toId) {
        continue;
      }
      if (segmentHitsRect(from, to, node)) {
        return true;
      }
    }
  }
  return false;
}

function segmentHitsRect(from: Point, to: Point, box: Box): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const p = [-dx, dx, -dy, dy];
  const q = [from.x - box.x, box.x + box.width - from.x, from.y - box.y, box.y + box.height - from.y];
  let t0 = 0;
  let t1 = 1;
  for (let index = 0; index < 4; index += 1) {
    const velocity = p[index] ?? 0;
    const distance = q[index] ?? 0;
    if (velocity === 0) {
      if (distance < 0) {
        return false;
      }
      continue;
    }
    const hit = distance / velocity;
    if (velocity < 0) {
      if (hit > t1) {
        return false;
      }
      if (hit > t0) {
        t0 = hit;
      }
    } else if (hit < t0) {
      return false;
    } else if (hit < t1) {
      t1 = hit;
    }
  }
  return t0 <= t1;
}

function shiftIntoView(
  nodes: PlacedNode[],
  edges: PlacedEdge[],
): { nodes: PlacedNode[]; edges: PlacedEdge[] } {
  let minX = MARGIN;
  let minY = MARGIN;
  const consider = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
  };
  for (const node of nodes) {
    consider(node.x, node.y);
  }
  for (const edge of edges) {
    for (const point of edge.points) {
      consider(point.x, point.y);
    }
    consider(edge.labelX - (edge.kind.length * 7) / 2, edge.labelY - LABEL_HEIGHT / 2);
  }
  const dx = MARGIN - minX;
  const dy = MARGIN - minY;
  if (dx === 0 && dy === 0) {
    return { nodes, edges };
  }
  return {
    nodes: nodes.map((node) => ({ ...node, x: node.x + dx, y: node.y + dy })),
    edges: edges.map((edge) => ({
      ...edge,
      points: edge.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
      labelX: edge.labelX + dx,
      labelY: edge.labelY + dy,
    })),
  };
}

function bounds(nodes: PlacedNode[], edges: PlacedEdge[], containerWidth: number): { width: number; height: number } {
  let width = Math.max(containerWidth, MARGIN * 2);
  let height = MARGIN;
  for (const node of nodes) {
    width = Math.max(width, node.x + node.width + MARGIN);
    height = Math.max(height, node.y + node.height + MARGIN);
  }
  for (const edge of edges) {
    for (const point of edge.points) {
      width = Math.max(width, point.x + MARGIN);
      height = Math.max(height, point.y + MARGIN);
    }
    width = Math.max(width, edge.labelX + (edge.kind.length * 7) / 2 + MARGIN);
    height = Math.max(height, edge.labelY + LABEL_HEIGHT / 2 + MARGIN);
  }
  return { width, height };
}

function sizeOf(nodes: PlacedNode[]): { width: number; height: number } {
  let width = MARGIN * 2;
  let height = MARGIN;
  for (const node of nodes) {
    width = Math.max(width, node.x + node.width + MARGIN);
    height = Math.max(height, node.y + node.height + MARGIN);
  }
  return { width, height };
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

function compareName(left: RelationNode, right: RelationNode): number {
  const byName = left.name.localeCompare(right.name, "ja");
  return byName === 0 ? left.id.localeCompare(right.id) : byName;
}

function center(box: PlacedNode): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function borderPoint(box: PlacedNode, toward: Point): Point {
  const origin = center(box);
  const dx = toward.x - origin.x;
  const dy = toward.y - origin.y;
  if (dx === 0 && dy === 0) {
    return origin;
  }
  const scaleX = dx === 0 ? Number.POSITIVE_INFINITY : box.width / 2 / Math.abs(dx);
  const scaleY = dy === 0 ? Number.POSITIVE_INFINITY : box.height / 2 / Math.abs(dy);
  const scale = Math.min(scaleX, scaleY);
  return { x: origin.x + dx * scale, y: origin.y + dy * scale };
}

function rectsOverlap(
  left: { x: number; y: number; width: number; height: number },
  right: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    left.x < right.x + right.width &&
    right.x < left.x + left.width &&
    left.y < right.y + right.height &&
    right.y < left.y + left.height
  );
}
