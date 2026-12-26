import { Button, Group, Text, TextInput, Title } from "@mantine/core";
import { useEffect, useState, type FormEvent } from "react";
import { isBuiltInStatus } from "../../shared/labels";
import {
  isStatusIcon,
  STATUS_ICONS,
  STATUS_LIMIT,
  STATUS_NAME_MAX,
  type CountedStatus,
  type StatusIconName,
} from "../../shared/statuses";
import { requestJson } from "../api";
import { statusColor } from "../statusColor";
import { useStatuses } from "../statuses";
import { IconShape, StatusIcon } from "./StatusIcon";

const ICONS = Object.keys(STATUS_ICONS).filter(isStatusIcon);

/** 状態の名前とアイコンを変え、新しい状態を足す。 */
export function StatusEditor() {
  const { items, settled, error, reload } = useStatuses();
  /** 編集中の状態の id。足すときは "new"。 */
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    // 消す前に見せる件数を、開いたときの数にする。
    void reload();
  }, [reload]);

  const item = items.find((one) => one.id === picked);
  const close = async () => {
    await reload();
    setPicked(null);
  };
  return (
    <div className="section-card">
      <Title order={2}>状態</Title>
      {error === null ? (
        <Text className="meta">押すと、名前とアイコンを変えられます。</Text>
      ) : (
        <Group gap="xs">
          <Text className="note">状態を読み込めませんでした。{error}</Text>
          <Button size="xs" onClick={() => void reload()}>
            読み込み直す
          </Button>
        </Group>
      )}
      <div className="status-list" role="group" aria-label="状態の一覧">
        {items.map((one) => (
          <button key={one.id} type="button" aria-pressed={one.id === picked} onClick={() => setPicked(one.id)}>
            <StatusIcon status={one.id} />
            {one.name}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={picked === "new"}
          disabled={!settled || error !== null || items.length >= STATUS_LIMIT}
          onClick={() => setPicked("new")}
        >
          足す
        </button>
      </div>
      {picked === "new" || item !== undefined ? (
        <StatusForm key={picked} item={item} items={items} onDone={close} onCancel={() => setPicked(null)} />
      ) : null}
    </div>
  );
}

function StatusForm(props: {
  item: CountedStatus | undefined;
  items: readonly CountedStatus[];
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const { item, items } = props;
  const [name, setName] = useState(item?.name ?? "");
  const [icon, setIcon] = useState<StatusIconName>(item?.icon ?? unusedIcon(items));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const color = statusColor(item ?? { id: "new", sortOrder: Math.max(...items.map((one) => one.sortOrder)) + 1 });

  async function send(method: "POST" | "PATCH" | "DELETE"): Promise<void> {
    setSaving(true);
    const result = await requestJson<unknown>(item === undefined ? "/api/statuses" : `/api/statuses/${item.id}`, {
      method,
      ...(method === "DELETE"
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify({ name, icon }) }),
    });
    if (result.success) {
      await props.onDone();
      return;
    }
    setSaving(false);
    setNotice(result.error.message);
  }

  function save(event: FormEvent): void {
    event.preventDefault();
    void send(item === undefined ? "POST" : "PATCH");
  }

  return (
    <form className="status-form" aria-label={item === undefined ? "状態を足す" : `${item.name} を編集`} onSubmit={save}>
      {notice === null ? null : <Text className="note">{notice}</Text>}
      <TextInput
        label="名前"
        maxLength={STATUS_NAME_MAX}
        value={name}
        data-autofocus
        autoFocus
        onChange={(event) => setName(event.currentTarget.value)}
      />
      <div className="status-icons" role="group" aria-label="アイコン">
        {ICONS.map((one) => (
          <button
            key={one}
            type="button"
            title={STATUS_ICONS[one]}
            aria-label={STATUS_ICONS[one]}
            aria-pressed={one === icon}
            onClick={() => setIcon(one)}
          >
            <IconShape icon={one} color={color} />
          </button>
        ))}
      </div>
      {confirming && item !== undefined ? (
        <Group gap="xs" role="group" aria-label={`${item.name} を消す`}>
          <Text size="sm">
            {item.count === 0 ? "付いている技術はありません。" : `付いている技術 ${item.count} 件は、未評価に戻ります。`}
          </Text>
          <Button size="xs" color="red" variant="filled" disabled={saving} onClick={() => void send("DELETE")}>
            消す
          </Button>
          <Button size="xs" autoFocus onClick={() => setConfirming(false)}>
            やめる
          </Button>
        </Group>
      ) : (
        <Group gap="xs">
          <Button type="submit" variant="filled" disabled={saving || name.trim().length === 0}>
            保存
          </Button>
          <Button onClick={props.onCancel}>やめる</Button>
          {item === undefined || isBuiltInStatus(item.id) ? null : (
            <button type="button" className="text-button tech-remove-button" onClick={() => setConfirming(true)}>
              この状態を消す
            </button>
          )}
        </Group>
      )}
    </form>
  );
}

function unusedIcon(items: readonly CountedStatus[]): StatusIconName {
  return ICONS.find((icon) => !items.some((item) => item.icon === icon)) ?? "flag";
}
