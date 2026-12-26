import { Popover, Text, VisuallyHidden } from "@mantine/core";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Link } from "react-router";
import type { TechStatus } from "../../shared/labels";
import { MAX_STARS, nextStars } from "../../shared/stars";
import { requestJson } from "../api";
import { shorten } from "../format";
import { useLongPress } from "../hooks/useLongPress";
import type { OverviewTech } from "../shelf";
import { starStyle } from "../starColor";
import { useStatuses } from "../statuses";
import { OpenSiteIcon, SiteLink, siteLinkOf } from "./SiteLink";
import { StatusIcon } from "./StatusIcon";

type TechItemProps = {
  tech: OverviewTech;
  /** スターの数を変える。閲覧だけの幅では null。 */
  onStars: ((stars: number, byKeyboard: boolean) => void) | null;
  /** 「⋯」の窓を開いたときと閉じたとき。描くたびに変わらない関数を渡す。 */
  onPanel: (open: boolean) => void;
  onRated: (status: TechStatus) => void;
  /** 右クリックか長押しをした位置。 */
  onMenu: (at: { x: number; y: number }) => void;
  /** 評価の下に足す操作。終わったら close で閉じる。 */
  actions?: (close: () => void) => ReactNode;
};

type TechNote = {
  reason: string | null;
  memos: { title: string; body: string; memoDate: string | null }[];
};

/** 触れてから説明を出すまでの時間。通り過ぎただけでは出さず、上の技術を隠さない。 */
const CARD_DELAY_MS = 500;
/** 説明を上に出すのに要る高さと幅。足りなければ、下か左へ向ける。 */
const CARD_HEIGHT = 220;
const CARD_WIDTH = 330;

type CardSide = { below: boolean; left: boolean };

/** 全体図の技術 1 件。押すたびにスターが増える。評価と移動は「⋯」から開く。閲覧だけの幅では詳細へ移る。 */
export function TechItem(props: TechItemProps) {
  const { tech, onStars, onPanel } = props;
  const [opened, setOpened] = useState(false);
  // 開いたまま、絞り込みなどで技術ごと消えたときも、閉じたことを伝える。
  useEffect(() => {
    if (!opened) {
      return;
    }
    onPanel(true);
    return () => onPanel(false);
  }, [opened, onPanel]);
  const longPress = useLongPress(props.onMenu);
  const [card, setCard] = useState<CardSide | null>(null);
  const waiting = useRef(0);
  useEffect(() => () => window.clearTimeout(waiting.current), []);
  function openCardSoon(event: PointerEvent<HTMLElement>): void {
    if (event.pointerType !== "mouse") {
      return;
    }
    const cell = event.currentTarget;
    waiting.current = window.setTimeout(() => {
      const { top, left } = cell.getBoundingClientRect();
      setCard({ below: top < CARD_HEIGHT, left: left + CARD_WIDTH > document.documentElement.clientWidth });
    }, CARD_DELAY_MS);
  }
  function closeCard(): void {
    window.clearTimeout(waiting.current);
    setCard(null);
  }
  const style = starStyle(tech.stars);
  const site = siteLinkOf(tech.siteUrl);
  if (onStars === null) {
    return (
      <Link className="tech-item" to={`/techs/${tech.id}`} style={style}>
        <TechName tech={tech} />
      </Link>
    );
  }
  return (
    <span className="tech-cell" onPointerEnter={openCardSoon} onPointerLeave={closeCard}>
      <button
        {...longPress}
        type="button"
        className="tech-item"
        data-tech={tech.id}
        style={style}
        // キーボードで押した click は、detail が 0 になる。
        onClick={(event) => onStars(nextStars(tech.stars), event.detail === 0)}
      >
        <TechName tech={tech} />
      </button>
      <span className="tech-tools" data-below={card?.below || undefined} data-left={card?.left || undefined}>
        {card === null ? null : (
          <div className="tech-card">
            <TechAbout tech={tech} />
          </div>
        )}
        <span className="tech-strip">
          {/* 色の濃さが表すスターの数を、触れたときに星で見せる。読み上げは名前の側で済んでいる。 */}
          <span className="tech-meaning" aria-hidden="true">
            <StatusIcon status={tech.status} />
            <span>{"★".repeat(tech.stars) + "☆".repeat(MAX_STARS - tech.stars)}</span>
          </span>
          {site === null ? null : (
            <a className="tech-site" {...site.anchor} aria-label={`${tech.name} の公式サイト`} title={`公式サイト ${site.host}`}>
              <OpenSiteIcon />
            </a>
          )}
          <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" trapFocus returnFocus>
            <Popover.Target>
              <button type="button" aria-label={`${tech.name} の評価と移動`} onClick={() => {
                  closeCard();
                  setOpened(!opened);
                }}>
                ⋯
              </button>
            </Popover.Target>
            <Popover.Dropdown aria-label={`${tech.name} の評価`}>
              <RatePanel
                {...props}
                onStars={onStars}
                onRated={(status) => {
                  setOpened(false);
                  props.onRated(status);
                }}
              >
                {props.actions?.(() => setOpened(false))}
              </RatePanel>
            </Popover.Dropdown>
          </Popover>
        </span>
      </span>
    </span>
  );
}

function TechName(props: { tech: OverviewTech }) {
  const { name, status, stars } = props.tech;
  return (
    <>
      <span>{name}</span>
      {" "}
      <StatusIcon status={status} stars={stars} labelled />
      {stars === 0 ? null : (
        <>
          {" "}
          <VisuallyHidden>スター {stars}</VisuallyHidden>
        </>
      )}
    </>
  );
}

/** スターの数を直接選ぶ。今と同じ数を押すと 0 に戻る。 */
function StarPicker(props: { tech: OverviewTech; onStars: (stars: number, byKeyboard: boolean) => void }) {
  const { tech, onStars } = props;
  return (
    <div className="star-picker" role="group" aria-label="スター">
      {Array.from({ length: MAX_STARS }, (_, index) => index + 1).map((stars) => (
        <button
          key={stars}
          type="button"
          aria-label={`スター ${stars}`}
          aria-pressed={stars === tech.stars}
          onClick={(event) => onStars(stars === tech.stars ? 0 : stars, event.detail === 0)}
        >
          {stars <= tech.stars ? "★" : "☆"}
        </button>
      ))}
    </div>
  );
}

/** 説明と、詳細と公式サイトへのリンク。 */
function TechAbout({ tech }: { tech: OverviewTech }) {
  const [note, setNote] = useState<TechNote | "failed" | null>(null);

  useEffect(() => {
    let current = true;
    void requestJson<TechNote>(`/api/techs/${tech.id}`).then((result) => {
      if (current) {
        setNote(result.success ? result.data : "failed");
      }
    });
    return () => {
      current = false;
    };
  }, [tech.id]);

  return (
    <>
      <TechExcerpt note={note} />
      <div className="rate-links">
        <Link to={`/techs/${tech.id}`}>詳しく見る</Link>
        <SiteLink url={tech.siteUrl} />
      </div>
    </>
  );
}

function RatePanel(props: {
  tech: OverviewTech;
  onStars: (stars: number, byKeyboard: boolean) => void;
  onRated: (status: TechStatus) => void;
  children: ReactNode;
}) {
  const { tech } = props;
  const { choices } = useStatuses();

  return (
    <div className="rate-panel">
      <TechAbout tech={tech} />
      <StarPicker tech={tech} onStars={props.onStars} />
      <div className="rate-options">
        {choices.map(({ id: status, name }, index) => (
          <button
            key={status}
            type="button"
            // 上のリンクではなく評価から始め、開いてすぐ Enter で評価できるようにする。
            data-autofocus={index === 0 || undefined}
            aria-pressed={status === tech.status}
            onClick={() => props.onRated(status === tech.status ? "unrated" : status)}
          >
            <StatusIcon status={status} />
            {name}
          </button>
        ))}
      </div>
      {props.children}
    </div>
  );
}

/** 自分が書いた理由を先に見せ、無ければ最新のメモの出だしを見せる。 */
function TechExcerpt({ note }: { note: TechNote | "failed" | null }) {
  if (note === null) {
    return <Text className="meta">読み込み中</Text>;
  }
  if (note === "failed") {
    return <Text className="meta">メモを読み込めませんでした</Text>;
  }
  if (note.reason !== null && note.reason.length > 0) {
    return <p className="tech-excerpt">{shorten(note.reason)}</p>;
  }
  const memo = note.memos[0];
  if (memo === undefined) {
    return <Text className="meta">メモはまだありません</Text>;
  }
  return (
    <p className="tech-excerpt">
      {shorten(memo.body.length > 0 ? memo.body : memo.title)}
      <small>{memo.memoDate === null ? "最新のメモから" : `${memo.memoDate} のメモから`}</small>
    </p>
  );
}
