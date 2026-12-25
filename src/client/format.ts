// 保存は UTC の ISO 文字列。画面では、見ている端末の日付で YYYY-MM-DD と出す。
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const EXCERPT_LENGTH = 90;

/** 改行と空白を詰め、出だしだけを返す。 */
export function shorten(text: string): string {
  const characters = [...text.replace(/\s+/g, " ").trim()];
  return characters.length <= EXCERPT_LENGTH
    ? characters.join("")
    : `${characters.slice(0, EXCERPT_LENGTH).join("")}…`;
}

/** メモの出だしを返す。本文が題名で始まるときは、同じ文を 2 度読ませないよう題名の続きから返す。 */
export function shortenAfterTitle(title: string, body: string): string {
  const flatTitle = title.replace(/\s+/g, " ").trim();
  const flatBody = body.replace(/\s+/g, " ").trim();
  if (!flatBody.startsWith(flatTitle)) {
    return shorten(flatBody);
  }
  const rest = flatBody.slice(flatTitle.length);
  // 題名の直後が区切りでなければ、単語の途中(「Go」と「Google」)なので削らない。
  return shorten(rest === "" || /^[\s、。]/.test(rest) ? rest.replace(/^[\s、。]+/, "") : flatBody);
}
