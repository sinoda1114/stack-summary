import type { TechStatus } from "./labels";

export type RelationKind = "runs_on" | "depends_on" | "related";

type Named = { id: string; name: string };

export type RelationNode = {
  id: string;
  name: string;
  status: TechStatus;
  /** 評価の強さ。0 は付けていない。 */
  stars: number;
  category: Named | null;
  subcategories: Named[];
  tags: string[];
};

export type RelationEdge = {
  fromId: string;
  toId: string;
  /** compared は、同じメモで主題と比較に出た組。保存はせず、メモの紐づけから求める。 */
  kind: RelationKind | "compared";
};

export type RelationGraph = {
  nodes: RelationNode[];
  edges: RelationEdge[];
};

/** 向きを区別しない、2 技術の組の印。 */
export function relationPairKey(leftId: string, rightId: string): string {
  return leftId < rightId ? `${leftId}\n${rightId}` : `${rightId}\n${leftId}`;
}
