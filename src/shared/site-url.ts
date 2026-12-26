/** 公式サイトとしてリンクにできる URL。読めない値と、javascript: などの http(s) 以外は null。 */
export function parseSiteUrl(text: string): URL | null {
  // URL.parse は Safari 17 以前に無い。
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}
