import type { RelationEdge, RelationNode } from "../shared/relations";
import { scatter, sharedLinks } from "./shared-links";

/** 点。技術か、同じ小分類やタグの技術を集める「まとまり」。 */
export type GraphNode = {
  id: string;
  name: string;
  /** まとまりは null。 */
  tech: RelationNode | null;
  color: string;
  radius: number;
  /** 名前が重なったとき、大きいほうを出す。 */
  weight: number;
  x?: number;
  y?: number;
  z?: number;
};

/** member はまとまりと技術、shared は共通点の多い技術どうし。 */
export type LinkKind = RelationEdge["kind"] | "member" | "shared";

// source と target は、描画ライブラリが読み込み後に id から点そのものへ書き換える。
export type GraphLink = {
  source: string | GraphNode;
  target: string | GraphNode;
  kind: LinkKind;
  /** 横の一覧に出す共通点。shared だけが持つ。 */
  names?: string[];
};

/** web は、まとまりを作らず、技術どうしを線だけでつなぐ。 */
export type Grouping = "web" | "category" | "tag";

export type GraphData = { grouping: Grouping; nodes: GraphNode[]; links: GraphLink[] };

export type RelationCanvasProps = {
  data: GraphData;
  width: number;
  height: number;
  selectedId: string | null;
  isActive: (node: GraphNode) => boolean;
  onSelect: (id: string | null) => void;
};

export const UNCATEGORIZED = "none";

type Palette = { surface: string; label: string; mutedNode: string; link: string; mutedLink: string };

const LIGHT: Palette = {
  surface: "#ffffff",
  label: "#14181f",
  mutedNode: "#dfe3e9",
  link: "#a9b1bd",
  mutedLink: "#eff1f4",
};
// 技術どうしの線が主役の図は、暗い地に光らせる。
const DARK: Palette = {
  surface: "#0a0e1a",
  label: "#eef2fa",
  mutedNode: "#232a3b",
  link: "#3c4a6b",
  mutedLink: "#141a29",
};

export function paletteOf(grouping: Grouping): Palette {
  return grouping === "web" ? DARK : LIGHT;
}

const UNCATEGORIZED_COLOR = "#a4acb8";
// 利用者が足した大分類は濃い灰にまとめる。
const OTHER_COLOR = "#4b5563";
const TAG_COLOR = "#14181f";
const CATEGORY_COLORS: Record<string, string> = {
  frontend: "#257de0",
  infra: "#f47230",
  "dev-tools": "#00b894",
  database: "#f2a600",
  "ai-model": "#ee7fac",
  "external-api": "#008a17",
  backend: "#6a4ce2",
  "ai-dev-tools": "#ec4647",
  language: "#0fa3b1",
  "app-build": "#9c6b30",
  devops: "#7c9a00",
  security: "#b5179e",
  "ai-app": "#c2410c",
  app: "#5b7c99",
  reference: "#8d99ae",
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

/** 暗い地でも沈まないよう、白を混ぜた色。 */
export function glowColor(color: string): string {
  const mixed = [1, 3, 5].map((at) => {
    const value = Number.parseInt(color.slice(at, at + 2), 16);
    return Math.round(value + (255 - value) * 0.3)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${mixed.join("")}`;
}

type Hub = { id: string; name: string; color: string; memberIds: string[] };

/** 技術を集める点。タグは、2 つ以上に共通し、出ている全部には付いていないものだけを出す。 */
function hubsOf(nodes: readonly RelationNode[], grouping: Grouping): Hub[] {
  if (grouping === "web") {
    return [];
  }
  const hubs = new Map<string, Hub>();
  const join = (id: string, name: string, color: string, techId: string) => {
    const hub = hubs.get(id) ?? { id, name, color, memberIds: [] };
    hub.memberIds.push(techId);
    hubs.set(id, hub);
  };
  for (const node of nodes) {
    if (grouping === "tag") {
      for (const tag of node.tags) {
        join(`tag:${tag}`, tag, TAG_COLOR, node.id);
      }
      continue;
    }
    const color = categoryColor(categoryKey(node));
    for (const subcategory of node.subcategories) {
      join(`subcategory:${subcategory.id}`, subcategory.name, color, node.id);
    }
    if (node.subcategories.length === 0) {
      join(`category:${categoryKey(node)}`, node.category?.name ?? "未分類", color, node.id);
    }
  }
  return [...hubs.values()].filter(
    (hub) =>
      grouping === "category" || (hub.memberIds.length > 1 && hub.memberIds.length < nodes.length),
  );
}

/** nodes だけの図。片方でも外れた線は出さない。all は絞り込む前のすべての技術。 */
export function toGraphData(
  nodes: readonly RelationNode[],
  edges: readonly RelationEdge[],
  grouping: Grouping,
  all: readonly RelationNode[],
): GraphData {
  const ids = new Set(nodes.map((node) => node.id));
  const hubs = hubsOf(nodes, grouping);
  const direct = edges
    .filter((edge) => ids.has(edge.fromId) && ids.has(edge.toId))
    .map((edge): GraphLink => ({ source: edge.fromId, target: edge.toId, kind: edge.kind }));
  const links = grouping === "web" ? withShared(direct, nodes, all) : direct;
  const degrees = new Map<string, number>();
  for (const id of links.flatMap((link) => [endId(link.source), endId(link.target)])) {
    degrees.set(id, (degrees.get(id) ?? 0) + 1);
  }
  return {
    grouping,
    nodes: [
      ...hubs.map(
        (hub): GraphNode => ({
          id: hub.id,
          name: hub.name,
          tech: null,
          color: hub.color,
          radius: 4 + Math.min(Math.sqrt(hub.memberIds.length) * 0.5, 5),
          weight: 100 + hub.memberIds.length,
        }),
      ),
      ...nodes.map((node): GraphNode => {
        const degree = degrees.get(node.id) ?? 0;
        return {
          id: node.id,
          name: node.name,
          tech: node,
          color: categoryColor(categoryKey(node)),
          radius: grouping === "web" ? 1.4 + Math.sqrt(degree) * 0.8 : 2.6 + node.stars * 0.7,
          weight: grouping === "web" ? degree : node.stars,
        };
      }),
    ],
    links: [
      ...hubs.flatMap((hub) =>
        hub.memberIds.map((id): GraphLink => ({ source: hub.id, target: id, kind: "member" })),
      ),
      ...links,
    ],
  };
}

/** 比べた組や保存した関係に、共通点の線を足す。同じ 2 技術は 1 本にして、共通点は名前だけ残す。 */
function withShared(
  direct: readonly GraphLink[],
  nodes: readonly RelationNode[],
  all: readonly RelationNode[],
): GraphLink[] {
  const pairKey = (link: GraphLink) => [endId(link.source), endId(link.target)].sort().join("\n");
  const links = new Map(direct.map((link) => [pairKey(link), link]));
  for (const { fromId, toId, names } of sharedLinks(nodes, all)) {
    const link: GraphLink = { source: fromId, target: toId, kind: "shared", names };
    const key = pairKey(link);
    links.set(key, { ...link, ...links.get(key) });
  }
  return [...links.values()];
}

/** まとまりの線は短く強く、技術どうしの線は長く弱くして、まとまりの形を保つ。 */
export function linkDistance(link: GraphLink): number {
  return link.kind === "member" ? 26 : link.kind === "shared" ? 34 : 90;
}

export function linkStrength(link: GraphLink): number {
  return link.kind === "member" ? 0.5 : link.kind === "shared" ? 0.3 : 0.03;
}

export function hasArrow(kind: LinkKind): boolean {
  return kind === "runs_on" || kind === "depends_on";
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

const KIND_LABELS: Record<RelationEdge["kind"] | "shared", { from: string; to: string }> = {
  runs_on: { from: "動く場所", to: "この上で動く" },
  depends_on: { from: "必要とする", to: "必要とされる" },
  related: { from: "関連する", to: "関連する" },
  compared: { from: "比較", to: "比較" },
  shared: { from: "", to: "" },
};

export type Connection = { node: GraphNode; label: string; names: string[] };

/** 選んだ点とつながる点。まとまりを先に、技術は名前の順に並べる。 */
export function connectionsOf(id: string, data: GraphData): Connection[] {
  const byId = new Map(data.nodes.map((node) => [node.id, node]));
  return data.links
    .flatMap((link): Connection[] => {
      const from = endId(link.source);
      const to = endId(link.target);
      if (from !== id && to !== id) {
        return [];
      }
      const node = byId.get(from === id ? to : from);
      if (node === undefined) {
        return [];
      }
      if (link.kind === "member") {
        return [{ node, label: node.tech !== null ? "" : data.grouping === "tag" ? "タグ" : "分類", names: [] }];
      }
      const label = KIND_LABELS[link.kind][from === id ? "from" : "to"];
      return [{ node, label, names: link.names ?? [] }];
    })
    .sort(
      (left, right) =>
        Number(right.node.tech === null) - Number(left.node.tech === null) ||
        left.node.name.localeCompare(right.node.name, "ja"),
    );
}

export function endId(end: string | GraphNode): string {
  return typeof end === "string" ? end : end.id;
}

/** 選んだ点から出る線か。選んでいなければ、どの線も目立たせる。 */
export function isLit(link: GraphLink, selectedId: string | null): boolean {
  return (
    selectedId === null || endId(link.source) === selectedId || endId(link.target) === selectedId
  );
}

/** 線の上を流れる光の数。選んだ点の線はすべて、選んでいなければ一部の線だけに流す。 */
export function pulses(link: GraphLink, selectedId: string | null): number {
  if (selectedId !== null) {
    return isLit(link, selectedId) ? 2 : 0;
  }
  return scatter(`${endId(link.source)}${endId(link.target)}`) % 5 === 0 ? 1 : 0;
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

/** 図に渡す前の空の図。力を決めてから中身を渡すために使う。 */
export const EMPTY_GRAPH: GraphData = { grouping: "category", nodes: [], links: [] };

// 同じ大分類(色)の点を寄せて、色のかたまりを作る。引く先は、いまの点の真ん中。
export function gatherByColor(strength: number): Force {
  const groups = new Map<string, (GraphNode & { vx?: number; vy?: number; vz?: number })[]>();
  const force = (alpha: number) => {
    for (const nodes of groups.values()) {
      const middle = (axis: "x" | "y" | "z") =>
        nodes.reduce((sum, node) => sum + (node[axis] ?? 0), 0) / nodes.length;
      const [x, y, z] = [middle("x"), middle("y"), middle("z")];
      for (const node of nodes) {
        node.vx = (node.vx ?? 0) + (x - (node.x ?? 0)) * strength * alpha;
        node.vy = (node.vy ?? 0) + (y - (node.y ?? 0)) * strength * alpha;
        node.vz = (node.vz ?? 0) + (z - (node.z ?? 0)) * strength * alpha;
      }
    }
  };
  return Object.assign(force, {
    initialize: (nodes: GraphNode[]) => {
      groups.clear();
      for (const node of nodes) {
        groups.set(node.color, [...(groups.get(node.color) ?? []), node]);
      }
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
    right.weight - left.weight;
}
