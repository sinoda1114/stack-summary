import { parseSiteUrl } from "../../shared/site-url";

/** 技術の公式サイトへのリンク。行き先が分かるように、ホスト名も出す。 */
export function SiteLink(props: { url: string | null }) {
  // SQL でまとめて入れた値は API の確認を通らないので、リンクにできない値でも画面を落とさない。
  const url = props.url === null ? null : parseSiteUrl(props.url);
  if (url === null) {
    return null;
  }
  return (
    <a className="site-link" href={url.href} target="_blank" rel="noreferrer">
      公式サイト <small>{url.host.replace(/^www\./, "")} ↗</small>
    </a>
  );
}
