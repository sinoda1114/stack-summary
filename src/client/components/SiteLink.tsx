/** 技術の公式サイトへのリンク。行き先が分かるように、ホスト名も出す。 */
export function SiteLink(props: { url: string }) {
  const host = linkHost(props.url);
  if (host === null) {
    return null;
  }
  return (
    <a className="site-link" href={props.url} target="_blank" rel="noreferrer">
      公式サイト <small>{host.replace(/^www\./, "")} ↗</small>
    </a>
  );
}

// SQL でまとめて入れた値は API の確認を通らないので、リンクにできない値でも画面を落とさない。
// URL.parse は Safari 17 以前に無い。
function linkHost(text: string): string | null {
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.host : null;
  } catch {
    return null;
  }
}
