import { Popover, Text } from "@mantine/core";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { TECH_STATUS_LABELS, TECH_STATUSES, type TechStatus } from "../../shared/labels";
import { requestJson } from "../api";
import { shorten } from "../format";
import { TECH_STATUS_COLOR } from "../statusColor";
import { SiteLink } from "./SiteLink";

type TechItemProps = {
  id: string;
  name: string;
  status: TechStatus;
  readOnly: boolean;
  onRated: (status: TechStatus) => void;
  /** 評価の下に足す操作。終わったら close で閉じる。 */
  actions?: (close: () => void) => ReactNode;
};

type TechNote = {
  reason: string | null;
  siteUrl: string | null;
  memos: { title: string; body: string; memoDate: string | null }[];
};

/** 全体図の技術 1 件。押すとその場で評価でき、閲覧だけの幅では詳細へ移る。 */
export function TechItem(props: TechItemProps) {
  const [opened, setOpened] = useState(false);
  if (props.readOnly) {
    return (
      <Link className="tech-item" to={`/techs/${props.id}`}>
        <TechName name={props.name} status={props.status} />
      </Link>
    );
  }
  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" trapFocus returnFocus>
      <Popover.Target>
        <button type="button" className="tech-item" data-tech={props.id} onClick={() => setOpened(!opened)}>
          <TechName name={props.name} status={props.status} />
        </button>
      </Popover.Target>
      <Popover.Dropdown aria-label={`${props.name} の評価`}>
        <RatePanel
          {...props}
          onRated={(status) => {
            setOpened(false);
            props.onRated(status);
          }}
        >
          {props.actions?.(() => setOpened(false))}
        </RatePanel>
      </Popover.Dropdown>
    </Popover>
  );
}

function TechName(props: { name: string; status: TechStatus }) {
  if (props.status === "unrated") {
    return <span>{props.name}</span>;
  }
  return (
    <>
      <span>{props.name}</span>{" "}
      <small style={{ color: `var(--mantine-color-${TECH_STATUS_COLOR[props.status]}-7)` }}>
        {TECH_STATUS_LABELS[props.status]}
      </small>
    </>
  );
}

function RatePanel(props: TechItemProps & { children: ReactNode }) {
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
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

  async function rate(status: TechStatus): Promise<void> {
    setSaving(true);
    const saved = await requestJson<unknown>(`/api/techs/${props.id}`, {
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
      <TechExcerpt note={note} />
      <div className="rate-links">
        <Link to={`/techs/${props.id}`}>詳しく見る</Link>
        <SiteLink url={note === null || note === "failed" ? null : note.siteUrl} />
      </div>
      <div className="rate-options">
        {TECH_STATUSES.map((status, index) => (
          <button
            key={status}
            type="button"
            // 上のリンクではなく評価から始め、開いてすぐ Enter で評価できるようにする。
            data-autofocus={index === 0 || undefined}
            aria-pressed={status === props.status}
            disabled={saving}
            onClick={() => void rate(status)}
          >
            {TECH_STATUS_LABELS[status]}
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
