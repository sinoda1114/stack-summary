import { Menu } from "@mantine/core";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { MAX_STARS } from "../../shared/stars";
import { useTechNote } from "../hooks/useTechNote";
import type { OverviewTech } from "../shelf";
import { starStyle } from "../starColor";
import { useStatuses } from "../statuses";
import type { Mark } from "./MarkBar";
import { OpenSiteIcon, siteLinkOf } from "./SiteLink";
import { StatusIcon } from "./StatusIcon";
import { detailPlace, TechDetailPane } from "./TechDetailPane";
import { TechExcerpt } from "./TechExcerpt";

const STARS = Array.from({ length: MAX_STARS + 1 }, (_, index) => index);

/** 状態を増やしても画面からはみ出さないよう、空きの広い側へ開いて収め、中を動かせるようにする。 */
const MIDDLEWARES = {
  shift: true,
  flip: true,
  size: {
    padding: 8,
    apply: ({ availableHeight, elements }: { availableHeight: number; elements: { floating: HTMLElement } }) => {
      elements.floating.style.maxHeight = `${availableHeight}px`;
    },
  },
};

/** 技術を右クリックか長押しした所に出すメニュー。スターを選んでも閉じず、続けて状態を選べる。 */
export function MarkMenu(props: {
  tech: OverviewTech;
  at: { x: number; y: number };
  /** 開いたときと閉じたとき。描くたびに変わらない関数を渡す。 */
  onPanel: (open: boolean) => void;
  onMark: (mark: Mark) => void;
  /** 詳細を開いた形で出す。 */
  startsWithDetail: boolean;
  /** 別の小分類への移動と、消す操作の窓を開く。 */
  onPlace: () => void;
  onClose: () => void;
}) {
  const { tech, at, onPanel, onMark, onPlace, onClose } = props;
  const { choices } = useStatuses();
  const site = siteLinkOf(tech.siteUrl);
  const note = useTechNote(tech.id);
  const dropdown = useRef<HTMLDivElement>(null);
  const [detailOpen, setDetailOpen] = useState(props.startsWithDetail);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  // メニューの位置が決まってから測る。説明が読み込まれるとメニューの高さが変わるので、測り直す。
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const menu = dropdown.current?.getBoundingClientRect();
      if (menu !== undefined) {
        setPlace(detailPlace(menu, { width: document.documentElement.clientWidth, height: window.innerHeight }));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [detailOpen, note]);
  const pressed = useRef(false);
  const [side] = useState(() => (at.y > window.innerHeight / 2 ? ("top-start" as const) : ("bottom-start" as const)));
  const [openedFrom] = useState(() => document.activeElement);
  useEffect(() => {
    onPanel(true);
    return () => onPanel(false);
  }, [onPanel]);
  useEffect(
    () => () => {
      // メニューごと消えるので、キーボードの位置は自分で戻す。別の所へ移した後なら触らない。
      if (document.activeElement === document.body && openedFrom instanceof HTMLElement) {
        openedFrom.focus({ preventScroll: true });
      }
    },
    [openedFrom],
  );
  return (
    <>
      {/* 外を押して閉じたとき、その下の技術にスターを付けないための幕。 */}
      <div
        className="mark-menu-back"
        onPointerDown={() => {
          pressed.current = true;
        }}
        onClick={() => {
          // 長押しで開いた指を離したときの click では閉じない。
          if (pressed.current) {
            onClose();
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          // 長押しで開いた後に、同じ指の contextmenu が遅れて届くことがある。
          if (pressed.current) {
            onClose();
          }
        }}
      />
      <Menu opened onClose={onClose} position={side} shadow="md" width={260} withinPortal closeOnClickOutside={false} middlewares={MIDDLEWARES}>
        <Menu.Target>
          {/* メニューの名前は、この要素の名前から取られる。 */}
          <span className="mark-menu-point" role="img" aria-label={`${tech.name} の状態とスター`} style={{ left: at.x, top: at.y }} />
        </Menu.Target>
        <Menu.Dropdown ref={dropdown} className="mark-menu" onContextMenu={(event) => event.preventDefault()}>
          <div className="mark-menu-main">
            <Menu.Label>{tech.name}</Menu.Label>
            {site === null ? null : (
              <Menu.Item component="a" {...site.anchor} leftSection={<OpenSiteIcon />} title={site.host}>
                公式サイト
              </Menu.Item>
            )}
            <div className="mark-menu-stars" role="group" aria-label="スター">
              {STARS.map((stars) => (
                <Menu.Item
                  key={stars}
                  className="mark-menu-star"
                  closeMenuOnClick={false}
                  aria-label={stars === 0 ? "スターなし" : `スター ${stars}`}
                  aria-current={stars === tech.stars}
                  style={starStyle(stars)}
                  onClick={() => onMark({ stars: stars === tech.stars ? 0 : stars })}
                >
                  {String(stars)}
                </Menu.Item>
              ))}
            </div>
            <Menu.Divider />
            {choices.map(({ id: status, name }) => {
              const removes = status === tech.status && status !== "unrated";
              return (
                <Menu.Item
                  key={status}
                  leftSection={<StatusIcon status={status} />}
                  rightSection={removes ? <span className="mark-menu-remove">外す</span> : null}
                  aria-current={status === tech.status}
                  onClick={() => onMark({ status: removes ? "unrated" : status })}
                >
                  {name}
                </Menu.Item>
              );
            })}
            <Menu.Divider />
            <div className="mark-menu-about">
              <TechExcerpt note={note} />
            </div>
            <Menu.Item
              closeMenuOnClick={false}
              aria-expanded={detailOpen}
              onClick={() => setDetailOpen(!detailOpen)}
            >
              {detailOpen ? "詳細を閉じる" : "詳しく見る"}
            </Menu.Item>
            <Menu.Item onClick={onPlace}>小分類を移す・消す</Menu.Item>
            <Menu.Divider />
            <Menu.Item component={Link} to="/settings">
              状態を編集
            </Menu.Item>
          </div>
          {detailOpen && place !== null ? <TechDetailPane tech={tech} note={note} place={place} /> : null}
        </Menu.Dropdown>
      </Menu>
    </>
  );
}
