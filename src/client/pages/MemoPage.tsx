import { Button, Stack, Text, TextInput, Title } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { requestJson } from "../api";
import { MemoResults } from "../components/MemoResults";
import { MemoText } from "../components/MemoText";
import { useIsMobile } from "../hooks/useIsMobile";
import { useKeptView } from "../hooks/useKeptView";
import { useMemoSearch } from "../hooks/useMemoSearch";
import { TYPING_PAUSE_MS, useUrlState, useUrlText } from "../hooks/useUrlState";

type MemoDetail = {
  id: string;
  title: string;
  body: string;
  memoDate: string | null;
  techs: { id: string; name: string; relation: "subject" | "comparison" }[];
  mentions: { name: string }[];
  similars: { id: string; title: string }[];
};

const RELATION_LABELS = { subject: "主題", comparison: "比較" } as const;

export function MemoPage() {
  const params = useParams();
  if (params.id !== undefined) {
    return <MemoDetailView id={params.id} />;
  }
  return <MemoSearch />;
}

function MemoSearch() {
  const [params, update] = useUrlState();
  const [q, setQ] = useUrlText(params.get("q") ?? "");
  const [searched] = useDebouncedValue(q.trim(), TYPING_PAUSE_MS);
  const search = useMemoSearch({ q: searched, tag: null });
  useKeptView(search.memos !== null);

  return (
    <Stack gap="lg">
      <Title order={1}>メモ</Title>
      <TextInput
        label="検索"
        value={q}
        onChange={(event) => {
          setQ(event.currentTarget.value);
          update({ q: event.currentTarget.value });
        }}
      />
      <MemoResults search={search} />
    </Stack>
  );
}

function MemoDetailView(props: { id: string }) {
  const mobile = useIsMobile();
  const [detail, setDetail] = useState<MemoDetail | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [seenId, setSeenId] = useState(props.id);
  const idRef = useRef(props.id);
  idRef.current = props.id;
  if (seenId !== props.id) {
    setSeenId(props.id);
    setDetail(null);
    setNotice(null);
  }

  useEffect(() => {
    let current = true;
    const id = props.id;
    void loadDetail(id).then((result) => {
      if (!current || idRef.current !== id) {
        return;
      }
      if (!result.success) {
        setDetail(null);
        setNotice(result.error?.message ?? "メモを取得できませんでした");
        return;
      }
      setNotice(null);
      setDetail(result.data);
    });
    return () => {
      current = false;
    };
  }, [props.id]);

  async function promote(name: string): Promise<void> {
    const memoId = props.id;
    const result = await requestJson<{ techId: string }>(`/api/mentions/promote`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memoId, name }),
    });
    if (idRef.current !== memoId) {
      return;
    }
    if (!result.success) {
      setNotice(result.error?.message ?? "格上げに失敗しました");
      return;
    }
    const loaded = await loadDetail(memoId);
    if (idRef.current !== memoId) {
      return;
    }
    if (!loaded.success) {
      setNotice(loaded.error?.message ?? "メモを取得できませんでした");
      return;
    }
    setNotice(null);
    setDetail(loaded.data);
  }

  if (notice !== null && detail === null) {
    return <Text className="note">{notice}</Text>;
  }
  if (detail === null || detail.id !== props.id) {
    return <Text className="meta">読み込み中</Text>;
  }

  return (
    <Stack gap="lg">
      <Title order={1}>{detail.title}</Title>
      {notice === null ? null : <Text className="note">{notice}</Text>}
      <Text className="meta">{detail.memoDate ?? "日付なし"}</Text>
      <div className="memo-body">
        <MemoText text={detail.body} />
      </div>
      {detail.techs.map((tech) => (
        <Text key={tech.id}>
          <Link to={`/techs/${tech.id}`}>
            {RELATION_LABELS[tech.relation]} {tech.name}
          </Link>
        </Text>
      ))}
      {detail.mentions.map((mention) => (
        <Stack key={mention.name} className="mention" gap="xs">
          <Text>言及 {mention.name}</Text>
          {mobile ? null : (
            <Button onClick={() => void promote(mention.name)}>格上げ</Button>
          )}
        </Stack>
      ))}
      {detail.similars.map((similar) => (
        <Text key={similar.id}>
          似たメモ <Link to={`/memos/${similar.id}`}>{similar.title}</Link>
        </Text>
      ))}
    </Stack>
  );
}

function loadDetail(id: string) {
  return requestJson<MemoDetail>(`/api/memos/${id}`);
}
