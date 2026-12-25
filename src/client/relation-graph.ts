import type { RelationEdge, RelationGraph, RelationKind, RelationNode } from "../shared/relations";

export type GraphNode = RelationNode & {
  color: string;
  degree: number;
  x?: number;
  y?: number;
  z?: number;
};

// source と target は、描画ライブラリが読み込み後に id から点そのものへ書き換える。
export type GraphLink = {
  source: string | GraphNode;
  target: string | GraphNode;
  kind: RelationKind;
};

export type GraphData = { nodes: GraphNode[]; links: GraphLink[] };

export type RelationCanvasProps = {
  data: GraphData;
  width: number;
  height: number;
  selectedId: string | null;
  isActive: (node: GraphNode) => boolean;
  onSelect: (id: string | null) => void;
};

export const UNCATEGORIZED = "none";
export const GRAPH_COLORS = {
  surface: "#ffffff",
  label: "#14181f",
  mutedNode: "#dfe3e9",
  link: "#a9b1bd",
  mutedLink: "#eff1f4",
} as const;

const UNCATEGORIZED_COLOR = "#a4acb8";
// 見分けられる色は 8 色までなので、ここに無い大分類は濃い灰にまとめる。
const OTHER_COLOR = "#4b5563";
const CATEGORY_COLORS: Record<string, string> = {
  frontend: "#257de0",
  infra: "#f47230",
  "dev-tools": "#00b894",
  database: "#f2a600",
  "ai-model": "#ee7fac",
  "external-api": "#008a17",
  backend: "#6a4ce2",
  "ai-dev-tools": "#ec4647",
};

export function categoryKey(node: RelationNode): string {
  return node.category?.id ?? UNCATEGORIZED;
}

export function categoryColor(key: string): string {
  if (key === UNCATEGORIZED) {
    return UNCATEGORIZED_COLOR;
  }
  return CATEGORY_COLORS[key] ?? OTHER_COLOR;
}

export function toGraphData(graph: RelationGraph): GraphData {
  const degree = new Map<string, number>();
  for (const edge of graph.edges) {
    degree.set(edge.fromId, (degree.get(edge.fromId) ?? 0) + 1);
    degree.set(edge.toId, (degree.get(edge.toId) ?? 0) + 1);
  }
  return {
    nodes: graph.nodes.map((node) => ({
      ...node,
      color: categoryColor(categoryKey(node)),
      degree: degree.get(node.id) ?? 0,
    })),
    links: graph.edges.map((edge) => ({
      source: edge.fromId,
      target: edge.toId,
      kind: edge.kind,
    })),
  };
}

export function listCategories(
  nodes: readonly RelationNode[],
): { key: string; name: string; count: number }[] {
  const found = new Map<string, { key: string; name: string; count: number }>();
  for (const node of nodes) {
    const key = categoryKey(node);
    const item = found.get(key) ?? { key, name: node.category?.name ?? "未分類", count: 0 };
    item.count += 1;
    found.set(key, item);
  }
  return [...found.values()].sort(
    (left, right) =>
      Number(left.key === UNCATEGORIZED) - Number(right.key === UNCATEGORIZED) ||
      right.count - left.count ||
      left.name.localeCompare(right.name, "ja"),
  );
}

const KIND_LABELS: Record<RelationKind, { from: string; to: string }> = {
  runs_on: { from: "動く場所", to: "この上で動く" },
  depends_on: { from: "必要とする", to: "必要とされる" },
  related: { from: "関連する", to: "関連する" },
};

export type Connection = { node: RelationNode; label: string };

export function connectionsOf(
  id: string,
  nodes: readonly RelationNode[],
  edges: readonly RelationEdge[],
): Connection[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return edges.flatMap((edge) => {
    if (edge.fromId !== id && edge.toId !== id) {
      return [];
    }
    const outgoing = edge.fromId === id;
    const node = byId.get(outgoing ? edge.toId : edge.fromId);
    return node === undefined
      ? []
      : [{ node, label: KIND_LABELS[edge.kind][outgoing ? "from" : "to"] }];
  });
}

export function endId(end: string | GraphNode): string {
  return typeof end === "string" ? end : end.id;
}

export function nodeRadius(node: GraphNode): number {
  return 3 + Math.min(node.degree, 12) * 0.7;
}

type Force = {
  (alpha: number): void;
  initialize: (nodes: GraphNode[]) => void;
};

// つながっていない塊どうしが離れすぎないよう、中心へ弱く引く。
export function pullToCenter(strength: { x: number; y: number; z: number }): Force {
  let nodes: (GraphNode & { vx?: number; vy?: number; vz?: number })[] = [];
  const force = (alpha: number) => {
    for (const node of nodes) {
      node.vx = (node.vx ?? 0) - (node.x ?? 0) * strength.x * alpha;
      node.vy = (node.vy ?? 0) - (node.y ?? 0) * strength.y * alpha;
      node.vz = (node.vz ?? 0) - (node.z ?? 0) * strength.z * alpha;
    }
  };
  return Object.assign(force, {
    initialize: (next: GraphNode[]) => {
      nodes = next;
    },
  });
}

export type Box = { x: number; y: number; width: number; height: number };

// 重なる名前は、先に置いたほう（優先度の高いほう）だけを残す。
export function claimSpace(taken: Box[], box: Box): boolean {
  const overlaps = taken.some(
    (other) =>
      other.x < box.x + box.width &&
      box.x < other.x + other.width &&
      other.y < box.y + box.height &&
      box.y < other.y + other.height,
  );
  if (!overlaps) {
    taken.push(box);
  }
  return !overlaps;
}

export function byLabelPriority(selectedId: string | null) {
  return (left: GraphNode, right: GraphNode): number =>
    Number(right.id === selectedId) - Number(left.id === selectedId) ||
    right.degree - left.degree;
}
