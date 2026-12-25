/**
 * 質問に近い順に並べる。同じ点（どの語も当たらないものを含む）は、渡された順のままにする。
 * 珍しい語ほど点を高くするので、「です」のようにどこにでもある語はほとんど効かない。
 */
export function rankByQuestion<T>(
  question: string,
  items: readonly T[],
  textOf: (item: T) => string,
): T[] {
  const texts = items.map((item) => normalize(textOf(item)));
  const scores = items.map(() => 0);
  for (const pattern of patternsOf(normalize(question))) {
    const hits = texts.flatMap((text, index) => (pattern.test(text) ? [index] : []));
    for (const index of hits) {
      scores[index] = (scores[index] ?? 0) + Math.log(1 + items.length / hits.length);
    }
  }
  return items
    .map((item, index) => ({ item, score: scores[index] ?? 0 }))
    .sort((left, right) => right.score - left.score)
    .map((ranked) => ranked.item);
}

// 英数字は単語の一致、日本語は区切りが無いので 2 文字ずつの一致で見る。
function patternsOf(question: string): RegExp[] {
  const words = new Set(question.match(/[a-z0-9]+/g) ?? []);
  const pairs = new Set<string>();
  for (const run of question.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー]+/gu) ?? []) {
    const letters = [...run];
    for (let index = 0; index + 1 < letters.length; index += 1) {
      pairs.add(`${letters[index]}${letters[index + 1]}`);
    }
  }
  return [
    ...[...words].map((word) => new RegExp(`(?<![a-z0-9])${word}(?![a-z0-9])`)),
    ...[...pairs].map((pair) => new RegExp(pair, "u")),
  ];
}

function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}
