import { Popover, Text } from "@mantine/core";
import { useState } from "react";
import { Link } from "react-router";
import { TECH_STATUS_LABELS, TECH_STATUSES, type TechStatus } from "../../shared/labels";
import { requestJson } from "../api";
import { TECH_STATUS_COLOR } from "../statusColor";

type TechItemProps = {
  id: string;
  name: string;
  status: TechStatus;
  readOnly: boolean;
  onRated: (status: TechStatus) => void;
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
        <button type="button" className="tech-item" onClick={() => setOpened(!opened)}>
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
        />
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

function RatePanel(props: TechItemProps) {
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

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
      <div className="rate-options">
        {TECH_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={status === props.status}
            disabled={saving}
            onClick={() => void rate(status)}
          >
            {TECH_STATUS_LABELS[status]}
          </button>
        ))}
      </div>
      <Link to={`/techs/${props.id}`}>詳しく見る</Link>
    </div>
  );
}
