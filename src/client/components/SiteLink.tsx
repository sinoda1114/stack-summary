import { parseSiteUrl } from "../../shared/site-url";

/** 公式サイトを別のタブで開くリンクの属性と、行き先が分かるホスト名。リンクにできなければ null。 */
export function siteLinkOf(value: string | null) {
  // SQL でまとめて入れた値は API の確認を通らないので、リンクにできない値でも画面を落とさない。
  const url = value === null ? null : parseSiteUrl(value);
  if (url === null) {
    return null;
  }
  return { anchor: { href: url.href, target: "_blank", rel: "noreferrer" }, host: url.host.replace(/^www\./, "") };
}

/** 別のタブで開くことを示すアイコン。 */
export function OpenSiteIcon() {
  return (
    <svg className="open-site-icon" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </svg>
  );
}

/** 技術の公式サイトへのリンク。 */
export function SiteLink(props: { url: string | null }) {
  const site = siteLinkOf(props.url);
  if (site === null) {
    return null;
  }
  return (
    <a className="site-link" {...site.anchor}>
      公式サイト <small>{site.host} ↗</small>
    </a>
  );
}
