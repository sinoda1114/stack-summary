import type { TechStatus } from "../../shared/labels";
import type {
  RelationEdge,
  RelationGraph,
  RelationKind,
  RelationNode,
} from "../../shared/relations";
import { STATUS_OF_T } from "./statuses";

export function relationPairKey(leftId: string, rightId: string): string {
  return leftId < rightId ? `${leftId}\n${rightId}` : `${rightId}\n${leftId}`;
}

export async function relationPairExists(
  db: D1Database,
  fromTechId: string,
  toTechId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found FROM tech_relations
       WHERE (from_tech_id = ? AND to_tech_id = ?)
          OR (from_tech_id = ? AND to_tech_id = ?)`,
    )
    .bind(fromTechId, toTechId, toTechId, fromTechId)
    .first<{ found: number }>();
  return row !== null;
}

export async function insertTechRelation(
  db: D1Database,
  input: { fromTechId: string; toTechId: string; kind: RelationKind },
): Promise<boolean> {
  if (input.fromTechId === input.toTechId) {
    return false;
  }
  try {
    await db
      .prepare(
        `INSERT INTO tech_relations (from_tech_id, to_tech_id, kind)
         VALUES (?, ?, ?)`,
      )
      .bind(input.fromTechId, input.toTechId, input.kind)
      .run();
    return true;
  } catch (error) {
    if (isConstraint(error)) {
      return false;
    }
    throw error;
  }
}

function isConstraint(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const message = error.message.toLowerCase();
  return message.includes("unique") || message.includes("constraint");
}

export async function loadRelationGraph(db: D1Database): Promise<RelationGraph> {
  const [techs, relations] = await db.batch<Record<string, string | null>>([
    db.prepare(
      `SELECT t.id, t.name, ${STATUS_OF_T} AS status, c.id AS category_id, c.name AS category_name
       FROM techs t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.id IN (
         SELECT from_tech_id FROM tech_relations
         UNION
         SELECT to_tech_id FROM tech_relations
       )`,
    ),
    db.prepare(
      `SELECT r.from_tech_id, r.to_tech_id, r.kind
       FROM tech_relations r
       JOIN techs f ON f.id = r.from_tech_id
       JOIN techs t ON t.id = r.to_tech_id
       ORDER BY f.name, t.name, r.kind`,
    ),
  ]);
  const nodes = (techs?.results ?? []) as {
    id: string;
    name: string;
    status: TechStatus;
    category_id: string | null;
    category_name: string | null;
  }[];
  const edges = (relations?.results ?? []) as {
    from_tech_id: string;
    to_tech_id: string;
    kind: RelationKind;
  }[];
  return {
    nodes: nodes
      .map(
        (row): RelationNode => ({
          id: row.id,
          name: row.name,
          status: row.status,
          category:
            row.category_id === null || row.category_name === null
              ? null
              : { id: row.category_id, name: row.category_name },
        }),
      )
      .sort((left, right) => left.name.localeCompare(right.name, "ja")),
    edges: edges.map(
      (row): RelationEdge => ({
        fromId: row.from_tech_id,
        toId: row.to_tech_id,
        kind: row.kind,
      }),
    ),
  };
}
