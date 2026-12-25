import { Select } from "@mantine/core";
import { useEffect, useState } from "react";
import { requestJson } from "../api";

type Choice = { id: string; name: string; categoryName: string };

/** 小分類を名前で探して選ぶ欄。技術の無い小分類も選べる。 */
export function SubcategorySelect(props: {
  label: string;
  exceptId: string | null;
  value: string | null;
  onChange: (choice: { id: string; name: string }) => void;
}) {
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void requestJson<Choice[]>("/api/subcategories").then((result) => {
      if (!current) {
        return;
      }
      setChoices(result.success ? result.data : []);
      setFailed(!result.success);
    });
    return () => {
      current = false;
    };
  }, []);

  const groups = new Map<string, { value: string; label: string }[]>();
  for (const choice of choices ?? []) {
    if (choice.id !== props.exceptId) {
      const group = groups.get(choice.categoryName) ?? [];
      groups.set(choice.categoryName, [...group, { value: choice.id, label: choice.name }]);
    }
  }

  return (
    <Select
      label={props.label}
      placeholder={choices === null ? "読み込み中" : "小分類を探す"}
      searchable
      disabled={choices === null}
      error={failed ? "小分類の一覧を読み込めませんでした" : null}
      nothingFoundMessage="当てはまる小分類がありません"
      comboboxProps={{ withinPortal: false }}
      maxDropdownHeight={240}
      data={[...groups].map(([group, items]) => ({ group, items }))}
      value={props.value}
      onChange={(id) => {
        const choice = choices?.find((item) => item.id === id);
        if (choice !== undefined) {
          props.onChange(choice);
        }
      }}
    />
  );
}
