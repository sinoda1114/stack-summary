/** 技術の公式サイトへのリンク。行き先が分かるように、ホスト名も出す。 */
export function SiteLink(props: { url: string }) {
  return (
    <a className="site-link" href={props.url} target="_blank" rel="noreferrer">
      公式サイト <small>{new URL(props.url).host.replace(/^www\./, "")} ↗</small>
    </a>
  );
}
