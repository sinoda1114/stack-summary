import { type RelationNode, relationPairKey } from "../shared/relations";

export type SharedLink = { fromId: string; toId: string; names: string[] };

/** 1 つの技術から選ぶ線の数。相手からも選ばれるので、出る線はこれより多いことがある。 */
const LINKS_PER_TECH = 3;
/** 「オープンソース」と「TypeScript」だけのような、ありふれた共通点では線を引かない。
 *  技術が 25 件より少ないと、共通点 1 つだけでは届かない。 */
const MIN_SCORE = 2.5;

type Pair = { left: RelationNode; right: RelationNode; score: number; names: string[] };

/**
 * 共通点の多い技術どうしを線で結ぶ。同じ小分類と同じタグを数え、付いている技術が少ないものほど重くする。
 * shown は、いま図に出ている技術。重さは絞り込みで変わらないよう、すべての技術から決める。
 */
export function sharedLinks(
  shown: readonly RelationNode[],
  all: readonly RelationNode[],
): SharedLink[] {
  const sizes = new Map<string, number>();
  for (const { key } of all.flatMap(traitsOf)) {
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  const members = new Map<string, { name: string; nodes: RelationNode[] }>();
  for (const node of shown) {
    for (const { key, name } of traitsOf(node)) {
      const group = members.get(key) ?? { name, nodes: [] };
      group.nodes.push(node);
      members.set(key, group);
    }
  }
  // 珍しい共通点から足すので、names も重い順に並ぶ。
  const traits = [...members]
    .map(([key, group]) => ({ key, ...group, weight: Math.log(all.length / (sizes.get(key) ?? 1)) }))
    .sort((left, right) => right.weight - left.weight || compare(left.key, right.key));

  const pairs = new Map<string, Pair>();
  let rest = traits.reduce((sum, trait) => sum + trait.weight, 0);
  for (const { name, nodes, weight } of traits) {
    // 残りをすべて足しても届かなければ、新しい組は作らない。ありふれたタグの膨大な組を数えずに済む。
    const canStart = rest >= MIN_SCORE;
    rest -= weight;
    const add = (left: RelationNode, right: RelationNode) => {
      const id = relationPairKey(left.id, right.id);
      const pair = pairs.get(id) ?? { left, right, score: 0, names: [] };
      pair.score += weight;
      pair.names.push(name);
      pairs.set(id, pair);
    };
    if (canStart) {
      for (const [index, one] of nodes.entries()) {
        for (const other of nodes.slice(index + 1)) {
          add(one, other);
        }
      }
      continue;
    }
    const having = new Set(nodes);
    for (const { left, right } of pairs.values()) {
      if (having.has(left) && having.has(right)) {
        add(left, right);
      }
    }
  }

  // 同点が多い。id の順では一部の技術に線が集まるので、散らした順にする。
  const ranked = [...pairs]
    .filter(([, pair]) => pair.score >= MIN_SCORE)
    .map(([id, pair]) => ({ id, pair, order: scatter(id) }))
    .sort(
      (left, right) =>
        right.pair.score - left.pair.score || left.order - right.order || compare(left.id, right.id),
    );
  const used = new Map<string, number>();
  const take = (id: string): boolean => {
    const count = used.get(id) ?? 0;
    used.set(id, count + 1);
    return count < LINKS_PER_TECH;
  };
  return ranked.flatMap(({ pair }) => {
    const chosen = [take(pair.left.id), take(pair.right.id)];
    return chosen.includes(true)
      ? [{ fromId: pair.left.id, toId: pair.right.id, names: pair.names }]
      : [];
  });
}

function traitsOf(node: RelationNode): { key: string; name: string }[] {
  return [
    ...node.subcategories.map(({ id, name }) => ({ key: `subcategory:${id}`, name })),
    ...node.tags.map((name) => ({ key: `tag:${name}`, name })),
  ];
}

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** 文字列から決まる、でたらめに見える数（FNV-1a）。開き直しても同じ図になる。 */
export function scatter(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}
