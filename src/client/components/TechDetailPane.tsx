import { Menu, Text } from "@mantine/core";
import type { CSSProperties } from "react";
import { shorten, shortenAfterTitle } from "../format";
import type { LoadedNote } from "../hooks/useTechNote";
import type { OverviewTech } from "../shelf";
import { descriptionIn, describeTech, type TechNote } from "../techNote";

const MEMO_LIMIT = 5;
const WIDTH = 380;
const GAP = 6;
const EDGE = 8;

/** メニューを動かさずに詳細を置く場所。右か左の広いほうへ、画面に収まる大きさで出す。 */
export function detailPlace(menu: DOMRect, screen: { width: number; height: number }): CSSProperties {
  const right = screen.width - menu.right - GAP - EDGE;
  const left = menu.left - GAP - EDGE;
  const toRight = right >= WIDTH || right >= left;
  const below = screen.height - menu.top - EDGE;
  const above = menu.bottom - EDGE;
  const toBottom = below >= above;
  return {
    width: Math.min(WIDTH, toRight ? right : left),
    maxHeight: toBottom ? below : above,
    [toRight ? "left" : "right"]: `calc(100% + ${GAP}px)`,
    [toBottom ? "top" : "bottom"]: -1,
  };
}

/** 右クリックのメニューの横に出す、技術の詳細。リンクは別のタブで開き、全体図を残す。 */
export function TechDetailPane(props: { tech: OverviewTech; note: LoadedNote; place: CSSProperties }) {
  const { tech, note } = props;
  return (
    <div className="tech-detail" role="group" aria-label={`${tech.name} の詳細`} style={props.place}>
      <Menu.Item {...newTab(`/techs/${tech.id}`)} rightSection={<span aria-hidden="true">↗</span>}>
        別ページで開く
      </Menu.Item>
      {note === null ? <Text className="meta">読み込み中</Text> : null}
      {note === "failed" ? <Text className="meta">詳細を読み込めませんでした</Text> : null}
      {note === null || note === "failed" ? null : <Detail note={note} />}
    </div>
  );
}

function Detail({ note }: { note: TechNote }) {
  const description = describeTech(note);
  const aliases = note.aliases.map((alias) => alias.label).filter((label) => label !== note.name);
  const rest = note.memos.length - MEMO_LIMIT;
  return (
    <>
      <p className="tech-detail-text">{description?.text ?? "この技術だけの説明はまだありません"}</p>
      {aliases.length === 0 ? null : <Text className="meta">別名 {aliases.join("、")}</Text>}
      {note.memos.length === 0 ? null : <Menu.Label>メモ {note.memos.length} 件</Menu.Label>}
      {note.memos.slice(0, MEMO_LIMIT).map((memo) => (
        <Menu.Item key={memo.id} {...newTab(`/memos/${memo.id}`)} className="tech-detail-memo">
          <span className="record-date">{memo.memoDate ?? "日付なし"}</span> {memo.title}
          <small>{memoExcerpt(note, memo)}</small>
        </Menu.Item>
      ))}
      {rest <= 0 ? null : <Text className="meta">ほか {rest} 件は、別ページで見られます</Text>}
    </>
  );
}

/** 比較として出るメモでは、この技術を説明する行があれば、出だしの代わりに見せる。 */
function memoExcerpt(note: TechNote, memo: TechNote["memos"][number]): string {
  const own = memo.relation === "comparison" ? descriptionIn(memo, note) : null;
  return own === null ? shortenAfterTitle(memo.title, memo.body) : shorten(own);
}

function newTab(href: string) {
  return { component: "a", href, target: "_blank", rel: "noreferrer", closeMenuOnClick: false } as const;
}
