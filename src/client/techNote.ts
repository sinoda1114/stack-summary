export type TechNote = {
  name: string;
  aliases: { label: string }[];
  reason: string | null;
  memos: { id: string; title: string; body: string; memoDate: string | null; relation: "subject" | "comparison" }[];
};

/** 技術の説明の文と、その文を取ったメモの日付。自分が書いた理由なら、メモは null。 */
export type TechDescription = { text: string; memo: { memoDate: string | null } | null };

const BULLET = /^[\s・•●*-]+/;
/**
 * 名前のすぐ後に来る区切り。「：」や「は」が続く行だけを説明とみなし、「React Native：」や「React から移る」を React に当てない。
 */
const NAME_END = String.raw`(?=\s*(?:[：:＝=（(,–—]|[-/]\s|は|とは|is\b|$))`;

/**
 * その技術自身の説明を選ぶ。自分が書いた理由、その技術が主題のメモ、比較として出るメモの中の名前から始まる行、の順に見る。
 * 比較のメモの出だしは別の技術の紹介なので、説明には使わない。
 */
export function describeTech(note: TechNote): TechDescription | null {
  if (note.reason !== null && note.reason.length > 0) {
    return { text: note.reason, memo: null };
  }
  const subject = note.memos.find((memo) => memo.relation === "subject");
  if (subject !== undefined) {
    return { text: subject.body.length > 0 ? subject.body : subject.title, memo: subject };
  }
  for (const memo of note.memos) {
    const text = descriptionIn(memo, note);
    if (text !== null) {
      return { text, memo };
    }
  }
  return null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 本文から「AEL：仕様を書く言語」のように名前から始まる行を探す。名前だけの見出しなら、続く文をつなぐ。
 * 文の途中で名前に触れる行は、別の技術の紹介であることが多いので使わない。
 */
export function descriptionIn(memo: { body: string }, tech: Pick<TechNote, "name" | "aliases">): string | null {
  const names = [tech.name, ...tech.aliases.map((alias) => alias.label)];
  const lines = memo.body
    .split("\n")
    .map((line) => withoutUrls(line).trim())
    .filter((line) => line.length > 0);
  // 「Go」と「go」のように普通の単語と重なる名前があるので、大文字と小文字まで同じ行を先に探す。
  for (const flags of ["", "i"]) {
    const label = new RegExp(`^(?:${names.map(escapeRegExp).join("|")})${NAME_END}`, flags);
    for (const [index, line] of lines.entries()) {
      const text = line.replace(BULLET, "");
      const rest = text.replace(label, "");
      if (rest === text) {
        continue;
      }
      if (rest.length > 0) {
        return text;
      }
      const next = lines[index + 1];
      if (next !== undefined && !BULLET.test(next) && !label.test(next)) {
        return `${text} ${next}`;
      }
    }
  }
  return null;
}

/** リンクは文字だけを残し、URL は消す。URL の中の名前には当てない。 */
function withoutUrls(line: string): string {
  return line.replace(/\[([^\]]*)\]\(https?:[^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "");
}
