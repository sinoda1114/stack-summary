import type { TechStatus } from "./labels";

export type RelationKind = "runs_on" | "depends_on" | "related";

export type RelationNode = {
  id: string;
  name: string;
  status: TechStatus;
  category: { id: string; name: string } | null;
};

export type RelationEdge = {
  fromId: string;
  toId: string;
  kind: RelationKind;
};

export type RelationGraph = {
  nodes: RelationNode[];
  edges: RelationEdge[];
};
