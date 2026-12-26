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
 * その技術自身の説明を選ぶ。自分が書いた理由、その技術が主題のメモ、比較として出るメモの中のその技術の行、の順に見る。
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
  const names = [note.name, ...note.aliases.map((alias) => alias.label)];
  const mentions = note.memos.flatMap((memo) => {
    const mention = findMention(memo.body, names);
    return mention === null ? [] : [{ ...mention, memo }];
  });
  // 「AEL：仕様を書く言語」のように名前から始まる行は、文の途中で触れる行より説明になる。
  return mentions.find((mention) => mention.leads) ?? mentions[0] ?? null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 本文から、名前から始まる行を探す。無ければ、名前を含む最初の行を返す。
 * 「Go」と「go」のように普通の単語と重なる名前があるので、大文字と小文字まで同じ行を先に探す。
 */
function findMention(body: string, names: string[]): { text: string; leads: boolean } | null {
  const lines = body
    .split("\n")
    .map((line) => withoutUrls(line).replace(BULLET, "").trim())
    .filter((line) => line.length > 0);
  for (const flags of ["", "i"]) {
    const patterns = names.map((name) => new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(name)}(?![A-Za-z0-9])`, flags));
    const positions = lines.map((line) => Math.min(...patterns.map((pattern) => pattern.exec(line)?.index ?? Infinity)));
    const leading = positions.indexOf(0);
    const index = leading >= 0 ? leading : positions.findIndex((position) => position < Infinity);
    const line = lines[index];
    if (line !== undefined) {
      // 名前だけの見出しなら、次の行が説明になる。
      const isHeading = names.some((name) => name.toLowerCase() === line.toLowerCase());
      const next = isHeading ? lines[index + 1] : undefined;
      return { text: next === undefined ? line : `${line} ${next}`, leads: leading >= 0 };
    }
  }
  return null;
}

/** リンクは文字だけを残し、URL は消す。URL の中の名前には当てない。 */
function withoutUrls(line: string): string {
  return line.replace(/\[([^\]]*)\]\(https?:[^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "");
}
