import { type RelationEdge, type RelationNode, relationPairKey } from "../shared/relations";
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
  /** 横の一覧に出す共通点。比べた組などの線も、共通点が多ければ持つ。 */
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

/** まとめ方ごとの見た目と並べ方。 */
type Look = {
  surface: string;
  label: string;
  mutedNode: string;
  link: string;
  litLink: string;
  mutedLink: string;
  nodeColor: (color: string) => string;
  /** 同じ大分類を寄せる強さ。 */
  gather: number;
  /** 線の上に光を流す。 */
  flows: boolean;
};

const LIGHT: Look = {
  surface: "#ffffff",
  label: "#14181f",
  mutedNode: "#dfe3e9",
  link: "#a9b1bd",
  litLink: "#7d8796",
  mutedLink: "#eff1f4",
  nodeColor: (color) => color,
  gather: 0.35,
  flows: false,
};

export const LOOKS: Record<Grouping, Look> = {
  // 技術どうしの線が主役なので、暗い地に光らせる。
  web: {
    surface: "#0a0e1a",
    label: "#eef2fa",
    mutedNode: "#232a3b",
    link: "rgba(143, 163, 200, 0.3)",
    litLink: "#c3d3f5",
    mutedLink: "rgba(143, 163, 200, 0.05)",
    nodeColor: glowColor,
    gather: 0.1,
    flows: true,
  },
  category: LIGHT,
  // タグは大分類をまたぐので、色では寄せない。
  tag: { ...LIGHT, gather: 0 },
};

export function linkColor(link: GraphLink, selectedId: string | null, look: Look): string {
  if (selectedId === null) {
    return look.link;
  }
  return isLit(link, selectedId) ? look.litLink : look.mutedLink;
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
  ui: "#008a17",
  design: "#1e3a8a",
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
function glowColor(color: string): string {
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
  const size = grouping === "web" ? sizeByLinks(links) : sizeByStars;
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
      ...nodes.map(
        (node): GraphNode => ({
          id: node.id,
          name: node.name,
          tech: node,
          color: categoryColor(categoryKey(node)),
          ...size(node),
        }),
      ),
    ],
    links: [
      ...hubs.flatMap((hub) =>
        hub.memberIds.map((id): GraphLink => ({ source: hub.id, target: id, kind: "member" })),
      ),
      ...links,
    ],
  };
}

type Size = Pick<GraphNode, "radius" | "weight">;

function sizeByStars({ stars }: RelationNode): Size {
  return { radius: 2.6 + stars * 0.7, weight: stars };
}

function sizeByLinks(links: readonly GraphLink[]): (node: RelationNode) => Size {
  const counts = new Map<string, number>();
  for (const id of links.flatMap((link) => [endId(link.source), endId(link.target)])) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return ({ id }) => {
    const count = counts.get(id) ?? 0;
    return { radius: 1.4 + Math.sqrt(count) * 0.8, weight: count };
  };
}

/** 比べた組や保存した関係に、共通点の線を足す。同じ 2 技術は元の線を残し、共通点の名前だけ添える。 */
function withShared(
  direct: readonly GraphLink[],
  nodes: readonly RelationNode[],
  all: readonly RelationNode[],
): GraphLink[] {
  const links = new Map(
    direct.map((link) => [relationPairKey(endId(link.source), endId(link.target)), link]),
  );
  for (const { fromId, toId, names } of sharedLinks(nodes, all)) {
    const key = relationPairKey(fromId, toId);
    const known = links.get(key);
    links.set(key, known ? { ...known, names } : { source: fromId, target: toId, kind: "shared", names });
  }
  return [...links.values()];
}

// まとまりと共通点の線は短く強く、比べた組などの線は長く弱くして、近いものどうしの形を保つ。
const PULLS: Partial<Record<LinkKind, { distance: number; strength: number }>> = {
  member: { distance: 26, strength: 0.5 },
  shared: { distance: 34, strength: 0.3 },
};
const LOOSE_PULL = { distance: 90, strength: 0.03 };

export function linkDistance(link: GraphLink): number {
  return (PULLS[link.kind] ?? LOOSE_PULL).distance;
}

export function linkStrength(link: GraphLink): number {
  return (PULLS[link.kind] ?? LOOSE_PULL).strength;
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

/** 選んだ点から出る線か。 */
export function isLit(link: GraphLink, selectedId: string | null): boolean {
  return endId(link.source) === selectedId || endId(link.target) === selectedId;
}

/** 選んでいないときに光を流す線か。全部に流すとうるさいので、決まった一部だけにする。 */
export function flowsIdly(link: GraphLink): boolean {
  return scatter(`${endId(link.source)}${endId(link.target)}`) % 5 === 0;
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
