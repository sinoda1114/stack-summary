import type { TechStatus } from "../../shared/labels";
import type {
  RelationEdge,
  RelationGraph,
  RelationKind,
  RelationNode,
} from "../../shared/relations";
import { STATUS_OF_T } from "./statuses";
import { tagNameKey } from "./tags";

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

/** すべての技術と、そのつながり。 */
export async function loadRelationGraph(db: D1Database): Promise<RelationGraph> {
  const [techs, subcategories, tags, relations, compared] = await db.batch([
    db.prepare(
      `SELECT t.id, t.name, ${STATUS_OF_T} AS status, t.stars, c.id AS category_id, c.name AS category_name
       FROM techs t
       LEFT JOIN categories c ON c.id = t.category_id`,
    ),
    db.prepare(
      `SELECT ts.tech_id, s.id, s.name
       FROM tech_subcategories ts
       JOIN subcategories s ON s.id = ts.subcategory_id
       ORDER BY s.sort_order, s.name`,
    ),
    db.prepare(
      `SELECT tt.tech_id, g.name
       FROM tech_tags tt
       JOIN tags g ON g.id = tt.tag_id
       ORDER BY g.name_key IS NULL, g.name`,
    ),
    db.prepare(
      `SELECT r.from_tech_id AS from_id, r.to_tech_id AS to_id, r.kind
       FROM tech_relations r
       JOIN techs f ON f.id = r.from_tech_id
       JOIN techs t ON t.id = r.to_tech_id
       ORDER BY f.name, t.name, r.kind`,
    ),
    db.prepare(
      `SELECT DISTINCT min(s.tech_id, c.tech_id) AS from_id, max(s.tech_id, c.tech_id) AS to_id,
              'compared' AS kind
       FROM memo_techs s
       JOIN memo_techs c ON c.memo_id = s.memo_id AND c.relation = 'comparison'
       WHERE s.relation = 'subject'
       ORDER BY from_id, to_id`,
    ),
  ]);
  const subcategoriesOf = groupByTech(
    (subcategories?.results ?? []) as { tech_id: string; id: string; name: string }[],
  );
  const tagsOf = groupByTech((tags?.results ?? []) as { tech_id: string; name: string }[]);
  // 種類や大文字だけが違う同じ名前のタグは、絞り込みの一覧(listTechTags)と同じく 1 つに見せる。
  const shownTag = new Map<string, string>();
  const tagNames = (techId: string) => {
    const names = new Set<string>();
    for (const { name } of tagsOf.get(techId) ?? []) {
      const key = tagNameKey(name);
      if (key !== null) {
        const shown = shownTag.get(key) ?? name;
        shownTag.set(key, shown);
        names.add(shown);
      }
    }
    return [...names];
  };
  const edges = new Map<string, RelationEdge>();
  for (const list of [relations, compared]) {
    for (const row of (list?.results ?? []) as { from_id: string; to_id: string; kind: RelationEdge["kind"] }[]) {
      const key = relationPairKey(row.from_id, row.to_id);
      if (!edges.has(key)) {
        edges.set(key, { fromId: row.from_id, toId: row.to_id, kind: row.kind });
      }
    }
  }
  return {
    nodes: (
      (techs?.results ?? []) as {
        id: string;
        name: string;
        status: TechStatus;
        stars: number;
        category_id: string | null;
        category_name: string | null;
      }[]
    )
      .map(
        (row): RelationNode => ({
          id: row.id,
          name: row.name,
          status: row.status,
          stars: row.stars,
          category:
            row.category_id === null || row.category_name === null
              ? null
              : { id: row.category_id, name: row.category_name },
          subcategories: (subcategoriesOf.get(row.id) ?? []).map(({ id, name }) => ({ id, name })),
          tags: tagNames(row.id),
        }),
      )
      .sort((left, right) => left.name.localeCompare(right.name, "ja")),
    edges: [...edges.values()],
  };
}

function groupByTech<T extends { tech_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.tech_id);
    if (group === undefined) {
      groups.set(row.tech_id, [row]);
    } else {
      group.push(row);
    }
  }
  return groups;
}
