import { Button, Stack, Text, Textarea, TextInput, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { createImport, listImports, reprocessImport, type ImportItem } from "../api";
import { ImportProgress } from "../components/ImportProgress";
import { useIsMobile } from "../hooks/useIsMobile";

export function ImportPage() {
  const mobile = useIsMobile();
  const [text, setText] = useState("");
  const [sourceLabel, setSourceLabel] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportItem[]>([]);

  useEffect(() => {
    void reload(setRows, setListNotice);
  }, []);

  async function onSubmit(): Promise<void> {
    const result = await createImport(text, sourceLabel);
    if (!result.success) {
      setMessage(result.error?.message ?? "取り込みに失敗しました");
      return;
    }
    setMessage(submitMessage(result.httpStatus, result.data));
    setText("");
    await reload(setRows, setListNotice);
    if (result.data.status === "failed") {
      keepRow(result.data);
    }
  }

  /** 履歴は新しい順に 50 件まで。それより古い失敗も、ここからやり直せるように行を残す。 */
  function keepRow(failed: ImportItem): void {
    setRows((rows) => (rows.some((row) => row.id === failed.id) ? rows : [failed, ...rows]));
  }

  async function onRetry(item: ImportItem): Promise<void> {
    const result = await reprocessImport(item.id);
    setMessage(result.success ? "もう一度処理を始めました" : result.error.message);
    await reload(setRows, setListNotice);
    if (!result.success) {
      keepRow(item);
    }
  }

  return (
    <Stack gap="lg">
      <Title order={1}>取り込み</Title>
      {mobile ? (
        <Text>
          この幅では取り込みを出しません。スマホ幅では閲覧だけを出すためです。取り込みはパソコンのブラウザでこのページを開いてください。
        </Text>
      ) : (
        <div className="section-card">
          <Stack>
            <Textarea
              label="貼り付け"
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              rows={10}
            />
            <TextInput
              label="出典"
              value={sourceLabel}
              onChange={(event) => setSourceLabel(event.currentTarget.value)}
            />
            <Button variant="filled" onClick={() => void onSubmit()}>取り込む</Button>
          </Stack>
        </div>
      )}
      {message === null ? null : <Text className="note">{message}</Text>}
      {listNotice === null ? null : <Text className="note">{listNotice}</Text>}
      <ImportProgress rows={rows} onRetry={mobile ? null : onRetry} />
    </Stack>
  );
}

function submitMessage(httpStatus: number, item: ImportItem): string {
  if (httpStatus === 202) {
    return "取り込みを開始しました";
  }
  if (item.status === "done") {
    return "同じ原文です";
  }
  if (item.status === "queued" || item.status === "processing") {
    return "処理中です";
  }
  return "前に失敗した原文です。下の履歴の「もう一度処理する」でやり直せます";
}

async function reload(
  setRows: (rows: ImportItem[]) => void,
  setListNotice: (message: string | null) => void,
): Promise<void> {
  const result = await listImports();
  if (!result.success) {
    setListNotice(result.error?.message ?? "取り込み履歴を取得できませんでした");
    return;
  }
  setListNotice(null);
  setRows(result.data);
}
