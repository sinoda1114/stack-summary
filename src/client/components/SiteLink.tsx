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

/** 公式サイトを示す地球のアイコン。 */
export function OpenSiteIcon() {
  return (
    <svg className="open-site-icon" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx={12} cy={12} r={9} />
      <path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18" />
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
      <OpenSiteIcon /> 公式サイト <small>{site.host}</small>
    </a>
  );
}
