import { Button, Group, Select, Stack, Text, Textarea, TextInput, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { TechStatus } from "../../shared/labels";
import { requestJson } from "../api";
import { formatDate, shortenAfterTitle } from "../format";
import { SiteLink } from "../components/SiteLink";
import { SubcategoryPeers } from "../components/SubcategoryPeers";
import { TechStatusMark } from "../components/StatusMark";
import {
  TechClassification,
  type TechClassificationFields,
} from "../components/TechClassification";
import { useIsMobile } from "../hooks/useIsMobile";
import { useStatuses } from "../statuses";

type TechDetail = TechClassificationFields & {
  name: string;
  status: TechStatus;
  reason: string | null;
  siteUrl: string | null;
  updatedAt: string;
  aliases: { label: string }[];
  memos: {
    id: string;
    title: string;
    body: string;
    memoDate: string | null;
    relation: "subject" | "comparison";
  }[];
};

const RELATION_LABELS = { subject: "主題", comparison: "比較" } as const;

const MEMO_LIMIT = 5;

export function TechPage() {
  const params = useParams();
  // 別の技術へ移ったら、前の技術の入力を残さない。
  return <TechView key={params.id} />;
}

function TechView() {
  const params = useParams();
  const mobile = useIsMobile();
  const { choices } = useStatuses();
  const [detail, setDetail] = useState<TechDetail | null>(null);
  // 触るまでは null。画面を開いた後で変わった値を、ほかの項目の保存のついでに戻さない。
  const [statusDraft, setStatusDraft] = useState<TechStatus | null>(null);
  const [reasonDraft, setReasonDraft] = useState<string | null>(null);
  const [siteUrlDraft, setSiteUrlDraft] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 分類とタグの保存とも共有し、1 つずつ保存する。応答の順が入れ替わると、古い内容が画面に残る。
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (params.id === undefined) {
      return;
    }
    const techId = params.id;
    let current = true;
    void requestJson<TechDetail>(`/api/techs/${techId}`).then((result) => {
      if (!current) {
        return;
      }
      if (!result.success) {
        setDetail(null);
        setNotice(result.error?.message ?? "技術を取得できませんでした");
        return;
      }
      setNotice(null);
      setDetail(result.data);
      setStatusDraft(null);
      setReasonDraft(null);
      setSiteUrlDraft(null);
    });
    return () => {
      current = false;
    };
  }, [params.id]);

  if (notice !== null && detail === null) {
    return <Text className="note">{notice}</Text>;
  }
  if (detail === null) {
    return <Text className="meta">読み込み中</Text>;
  }

  const saved = { status: detail.status, reason: detail.reason ?? "", siteUrl: detail.siteUrl ?? "" };
  const aliases = detail.aliases.map((alias) => alias.label).filter((label) => label !== detail.name);

  async function save(): Promise<void> {
    if (params.id === undefined) {
      return;
    }
    setSaving(true);
    const result = await requestJson<TechDetail>(`/api/techs/${params.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        status: edited(statusDraft, saved.status),
        reason: edited(reasonDraft, saved.reason),
        siteUrl: edited(siteUrlDraft, saved.siteUrl),
      }),
    });
    setSaving(false);
    if (!result.success) {
      setNotice(result.error?.message ?? "保存に失敗しました");
      return;
    }
    setNotice(null);
    show(result.data, {
      status: statusDraft ?? saved.status,
      reason: reasonDraft ?? saved.reason,
      siteUrl: siteUrlDraft ?? saved.siteUrl,
    });
  }

  /** 保存した結果を出す。settled と同じ入力は用が済んだので捨て、応答を待つ間に書き足した入力は残す。 */
  function show(next: TechDetail, settled: typeof saved): void {
    setDetail(next);
    setStatusDraft((draft) => (draft === settled.status ? null : draft));
    setReasonDraft((draft) => (draft === settled.reason ? null : draft));
    setSiteUrlDraft((draft) => (draft === settled.siteUrl ? null : draft));
  }

  return (
    <Stack gap="lg">
      <Title order={1}>{detail.name}</Title>
      <SiteLink url={detail.siteUrl} />
      {notice === null ? null : <Text className="note">{notice}</Text>}
      <Text className="meta">
        最終更新 {formatDate(detail.updatedAt)}
        {aliases.length === 0 ? null : `、別名 ${aliases.join("、")}`}
      </Text>
      {mobile ? (
        <Group gap="sm">
          <TechStatusMark status={detail.status} />
          <Text>{detail.reason ?? ""}</Text>
        </Group>
      ) : (
        <div className="section-card">
          <Stack className="form">
            <Select
              label="状態"
              allowDeselect={false}
              data={choices.map(({ id, name }) => ({ value: id, label: name }))}
              value={statusDraft ?? saved.status}
              onChange={setStatusDraft}
            />
            <Textarea label="理由" value={reasonDraft ?? saved.reason} onChange={(event) => setReasonDraft(event.currentTarget.value)} />
            <TextInput
              label="公式サイト"
              type="url"
              placeholder="https://"
              value={siteUrlDraft ?? saved.siteUrl}
              onChange={(event) => setSiteUrlDraft(event.currentTarget.value)}
            />
            <Button variant="filled" disabled={saving} onClick={() => void save()}>保存</Button>
          </Stack>
        </div>
      )}
      {detail.memos.length === 0 ? null : <TechMemos memos={detail.memos} />}
      {detail.subcategoryIds.map((id) => (
        <SubcategoryPeers key={id} subcategoryId={id} techId={detail.id} />
      ))}
      <section>
        <Title order={2} mb="sm">
          分類とタグ
        </Title>
        <div className="section-card">
          <TechClassification
            key={detail.id}
            tech={detail}
            readOnly={mobile}
            saving={saving}
            setSaving={setSaving}
            onSaved={(next) => show(next, saved)}
          />
        </div>
      </section>
      {mobile ? null : (
        <section>
          <Title order={2} mb="sm">
            同じ技術をまとめる
          </Title>
          <div className="section-card">
            <div className="form">
              <MergeBox sourceId={params.id} />
            </div>
          </div>
        </section>
      )}
    </Stack>
  );
}

/** 保存されている値から変えたものだけを送る。JSON にすると undefined の項目は消える。 */
function edited<T>(draft: T | null, saved: T): T | undefined {
  return draft === null || draft === saved ? undefined : draft;
}

function TechMemos(props: { memos: TechDetail["memos"] }) {
  const [open, setOpen] = useState(false);
  const rest = props.memos.length - MEMO_LIMIT;
  return (
    <section>
      <Title order={2} mb="sm">
        メモ <small className="meta">{props.memos.length} 件</small>
      </Title>
      <Stack gap="xs" align="flex-start">
        <Stack gap={0} className="record-list" w="100%">
          {(open ? props.memos : props.memos.slice(0, MEMO_LIMIT)).map((memo) => (
            <div key={memo.id} className="record-row">
              <Link to={`/memos/${memo.id}`}>
                <span className="record-date">{memo.memoDate ?? "日付なし"}</span>{" "}
                <span className="record-kind">{RELATION_LABELS[memo.relation]}</span>{" "}
                <span className="record-text">
                  {memo.title}
                  <small>{shortenAfterTitle(memo.title, memo.body)}</small>
                </span>
              </Link>
            </div>
          ))}
        </Stack>
        {rest <= 0 ? null : (
          <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "閉じる" : `ほか ${rest} 件`}
          </button>
        )}
      </Stack>
    </section>
  );
}

function MergeBox(props: { sourceId: string | undefined }) {
  const [intoId, setIntoId] = useState<string | null>(null);
  const [options, setOptions] = useState<{ value: string; label: string }[]>([]);
  const [needsChoice, setNeedsChoice] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void requestJson<{ id: string; name: string }[]>("/api/techs").then((result) => {
      if (!current) {
        return;
      }
      if (!result.success) {
        setNotice(result.error?.message ?? "技術一覧を取得できませんでした");
        return;
      }
      setNotice(null);
      setOptions(
        result.data
          .filter((tech) => tech.id !== props.sourceId)
          .map((tech) => ({ value: tech.id, label: tech.name })),
      );
    });
    return () => {
      current = false;
    };
  }, [props.sourceId]);

  async function merge(reasonChoice?: "into" | "source"): Promise<void> {
    if (props.sourceId === undefined || intoId === null) {
      return;
    }
    const result = await requestJson<{ intoId: string }>(`/api/techs/${props.sourceId}/merge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ intoId, reasonChoice }),
    });
    if (!result.success) {
      setNeedsChoice(result.error?.code === "reason_conflict");
      setNotice(result.error?.message ?? "統合できませんでした");
      return;
    }
    setNeedsChoice(false);
    setNotice("統合しました");
  }

  return (
    <Stack>
      {notice === null ? null : <Text>{notice}</Text>}
      <Select label="統合先" data={options} value={intoId} onChange={setIntoId} />
      <Button onClick={() => void merge()}>統合</Button>
      {needsChoice ? (
        <Stack>
          <Text>残す理由を選んでください</Text>
          <Button onClick={() => void merge("into")}>残す側の理由</Button>
          <Button onClick={() => void merge("source")}>統合元の理由</Button>
        </Stack>
      ) : null}
    </Stack>
  );
}
