// 技術の名前はほとんど英字なので、英字の語が当たった行を、日本語だけが当たった行より必ず先にする。
const LATIN_WORD_WEIGHT = 1000;

/**
 * 新しい順の行から、質問に近いものを上限まで選ぶ。返す順は新しい順のまま。
 * 「最近入れたものは？」に答えられるよう、新しい `newest` 件は質問に関係なく残す。
 */
export function selectForQuestion<T>(
  question: string,
  rows: readonly T[],
  textOf: (row: T) => string,
  limit: { total: number; newest: number },
): T[] {
  const scores = scoresOf(question, rows.map(textOf));
  const older = rows
    .map((_, index) => index)
    .slice(limit.newest)
    .sort((left, right) => (scores[right] ?? 0) - (scores[left] ?? 0))
    .slice(0, limit.total - limit.newest);
  const chosen = new Set(older);
  return rows.filter((_, index) => index < limit.newest || chosen.has(index));
}

// 当たった語の点を足す。多くの行にある語ほど点を低くする。
function scoresOf(question: string, texts: readonly string[]): number[] {
  const scores = texts.map(() => 0);
  const normalized = texts.map(normalize);
  for (const { pattern, weight } of termsOf(normalize(question))) {
    const hits = normalized.flatMap((text, index) => (pattern.test(text) ? [index] : []));
    for (const index of hits) {
      scores[index] = (scores[index] ?? 0) + weight * Math.log(1 + texts.length / hits.length);
    }
  }
  return scores;
}

// 英数字は単語、漢字とカタカナは 2 文字ずつ。ひらがなは「教えてください」のような言い回しが多いので見ない。
function termsOf(question: string): { pattern: RegExp; weight: number }[] {
  const words = new Set(question.match(/[a-z0-9]+/g) ?? []);
  const pieces = new Set<string>();
  for (const run of question.match(/[\p{sc=Han}\p{sc=Katakana}ー]+/gu) ?? []) {
    const letters = [...run];
    if (letters.length === 1) {
      pieces.add(run);
    }
    for (let index = 0; index + 1 < letters.length; index += 1) {
      pieces.add(`${letters[index]}${letters[index + 1]}`);
    }
  }
  return [
    ...[...words].map((word) => ({
      pattern: new RegExp(`(?<![a-z0-9])${word}(?![a-z0-9])`),
      weight: /[a-z]/.test(word) ? LATIN_WORD_WEIGHT : 1,
    })),
    ...[...pieces].map((piece) => ({ pattern: new RegExp(piece, "u"), weight: 1 })),
  ];
}

function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}
