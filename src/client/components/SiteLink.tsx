/** 技術の公式サイトへのリンク。行き先が分かるように、ホスト名も出す。 */
export function SiteLink(props: { url: string }) {
  // SQL でまとめて入れた値は API の確認を通らないので、読めない URL でも画面を落とさない。
  const host = URL.parse(props.url)?.host;
  if (host === undefined) {
    return null;
  }
  return (
    <a className="site-link" href={props.url} target="_blank" rel="noreferrer">
      公式サイト <small>{host.replace(/^www\./, "")} ↗</small>
    </a>
  );
}
