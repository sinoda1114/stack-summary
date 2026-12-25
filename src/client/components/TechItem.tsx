import { Popover, Text } from "@mantine/core";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { TECH_STATUS_LABELS, TECH_STATUSES, type TechStatus } from "../../shared/labels";
import { MAX_STARS, nextStars, type TechMarks } from "../../shared/marks";
import { requestJson } from "../api";
import { shorten } from "../format";
import type { OverviewTech } from "../shelf";
import { starStyle, statusTextColor } from "../starColor";
import { EyeIcon, HeartIcon } from "./MarkIcons";

type TechItemProps = {
  tech: OverviewTech;
  /** 印を付ける。閲覧だけの幅では null。 */
  onMark: ((change: Partial<TechMarks>) => void) | null;
  onRated: (status: TechStatus) => void;
  /** 評価の下に足す操作。終わったら close で閉じる。 */
  actions?: (close: () => void) => ReactNode;
};

type TechNote = {
  reason: string | null;
  memos: { title: string; body: string; memoDate: string | null }[];
};

/** 全体図の技術 1 件。押すたびにスターが増える。評価と移動は「⋯」から開く。閲覧だけの幅では詳細へ移る。 */
export function TechItem(props: TechItemProps) {
  const { tech, onMark } = props;
  const [opened, setOpened] = useState(false);
  const style = starStyle(tech.stars);
  if (onMark === null) {
    return (
      <Link className="tech-item" to={`/techs/${tech.id}`} style={style}>
        <TechName tech={tech} />
      </Link>
    );
  }
  return (
    <span className="tech-cell">
      <button
        type="button"
        className="tech-item"
        data-tech={tech.id}
        style={style}
        onClick={() => onMark({ stars: nextStars(tech.stars) })}
      >
        <TechName tech={tech} />
      </button>
      <span className="tech-tools">
        {/* 同じ印は「⋯」の窓でも付けられるので、キーボードの順には入れない。 */}
        <MarkToggles tech={tech} onMark={onMark} tabIndex={-1} />
        <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" trapFocus returnFocus>
          <Popover.Target>
            <button type="button" aria-label={`${tech.name} の評価と移動`} onClick={() => setOpened(!opened)}>
              ⋯
            </button>
          </Popover.Target>
          <Popover.Dropdown aria-label={`${tech.name} の評価`}>
            <RatePanel
              {...props}
              onMark={onMark}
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
  );
}

function TechName(props: { tech: OverviewTech }) {
  const { name, status, stars, following, favorite } = props.tech;
  return (
    <>
      <span>{name}</span>
      {status === "unrated" ? null : (
        <>
          {" "}
          <small style={{ color: statusTextColor(status, stars) }}>{TECH_STATUS_LABELS[status]}</small>
        </>
      )}
      {stars === 0 ? null : (
        <>
          {" "}
          <small>★{stars}</small>
        </>
      )}
      {following ? <> <EyeIcon label="注目" /></> : null}
      {favorite ? <> <HeartIcon label="お気に入り" filled /></> : null}
    </>
  );
}

function MarkToggles(props: { tech: OverviewTech; onMark: (change: Partial<TechMarks>) => void; tabIndex?: number }) {
  const { tech, onMark, tabIndex } = props;
  return (
    <>
      <button
        type="button"
        className="mark-following"
        title="注目"
        aria-label={`${tech.name} を注目にする`}
        aria-pressed={tech.following}
        tabIndex={tabIndex}
        onClick={() => onMark({ following: !tech.following })}
      >
        <EyeIcon />
      </button>
      <button
        type="button"
        className="mark-favorite"
        title="お気に入り"
        aria-label={`${tech.name} をお気に入りにする`}
        aria-pressed={tech.favorite}
        tabIndex={tabIndex}
        onClick={() => onMark({ favorite: !tech.favorite })}
      >
        <HeartIcon filled={tech.favorite} />
      </button>
    </>
  );
}

/** スターの数を直接選ぶ。今と同じ数を押すと 0 に戻る。 */
function StarPicker(props: { tech: OverviewTech; onMark: (change: Partial<TechMarks>) => void }) {
  const { tech, onMark } = props;
  return (
    <div className="star-picker" role="group" aria-label="スターと印">
      {Array.from({ length: MAX_STARS }, (_, index) => index + 1).map((stars) => (
        <button
          key={stars}
          type="button"
          aria-label={`スター ${stars}`}
          aria-pressed={stars === tech.stars}
          onClick={() => onMark({ stars: stars === tech.stars ? 0 : stars })}
        >
          {stars <= tech.stars ? "★" : "☆"}
        </button>
      ))}
      <MarkToggles tech={tech} onMark={onMark} />
    </div>
  );
}

function RatePanel(props: {
  tech: OverviewTech;
  onMark: (change: Partial<TechMarks>) => void;
  onRated: (status: TechStatus) => void;
  children: ReactNode;
}) {
  const { tech } = props;
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function rate(status: TechStatus): Promise<void> {
    setSaving(true);
    const saved = await requestJson<unknown>(`/api/techs/${tech.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    setSaving(false);
    if (!saved.success) {
      setNotice(saved.error.message);
      return;
    }
    props.onRated(status);
  }

  return (
    <div className="rate-panel">
      {notice === null ? null : <Text className="note">{notice}</Text>}
      <TechExcerpt id={tech.id} />
      <StarPicker tech={tech} onMark={props.onMark} />
      <div className="rate-options">
        {TECH_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={status === tech.status}
            disabled={saving}
            onClick={() => void rate(status)}
          >
            {TECH_STATUS_LABELS[status]}
          </button>
        ))}
      </div>
      {props.children}
      <Link to={`/techs/${tech.id}`}>詳しく見る</Link>
    </div>
  );
}

/** 自分が書いた理由を先に見せ、無ければ最新のメモの出だしを見せる。 */
function TechExcerpt(props: { id: string }) {
  const [note, setNote] = useState<TechNote | "failed" | null>(null);

  useEffect(() => {
    let current = true;
    void requestJson<TechNote>(`/api/techs/${props.id}`).then((result) => {
      if (current) {
        setNote(result.success ? result.data : "failed");
      }
    });
    return () => {
      current = false;
    };
  }, [props.id]);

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
