import { Button, Kbd, Select, Stack, Tabs, Text, TextInput, Title } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type TechStatus } from "../../shared/labels";
import { requestJson } from "../api";
import { useIsMobile } from "../hooks/useIsMobile";
import { useStatuses } from "../statuses";

type InboxTech = {
  id: string;
  name: string;
  status: TechStatus;
};

type Unreviewed = {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
};

type CategoryItem = { id: string; name: string };

export function InboxPage() {
  const mobile = useIsMobile();
  const { choices, nameOf } = useStatuses();
  const [params] = useSearchParams();
  const [unrated, setUnrated] = useState<InboxTech[]>([]);
  const [unclassified, setUnclassified] = useState<InboxTech[]>([]);
  const [fresh, setFresh] = useState<Unreviewed[]>([]);
  const [mergeTargets, setMergeTargets] = useState<Unreviewed[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>("adopted");
  const [rename, setRename] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [intoId, setIntoId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    void reload();
  }, []);

  async function reload(): Promise<void> {
    const [rated, open, review, targets, categoryBody] = await Promise.all([
      requestJson<InboxTech[]>("/api/inbox/unrated"),
      requestJson<InboxTech[]>("/api/inbox/unclassified"),
      requestJson<Unreviewed[]>("/api/inbox/subcategories"),
      requestJson<Unreviewed[]>("/api/subcategories"),
      requestJson<CategoryItem[]>("/api/categories"),
    ]);
    if (!rated.success || !open.success || !review.success || !targets.success || !categoryBody.success) {
      const failed = [rated, open, review, targets, categoryBody].find((result) => !result.success);
      setNotice(
        failed !== undefined && !failed.success ? failed.error.message : "未整理の一覧を取得できませんでした",
      );
      return;
    }
    setNotice(null);
    setUnrated(rated.data);
    setUnclassified(open.data);
    setFresh(review.data);
    setMergeTargets(targets.data);
    setCategories(categoryBody.data);
    setLoaded(true);
    // 統合は元に戻せないので、前の小分類で選んだ統合先を次へ引き継がない。
    setIntoId(null);
    const first = review.data[0];
    if (first !== undefined) {
      setRename(first.name);
      setCategoryId(first.categoryId);
    }
  }

  const tabCount = (items: unknown[]) => (loaded ? ` ${items.length}` : "");
  const current = unrated[0];

  /** 一覧を取り直すまで次の保存を受けない。続けて押すと、同じ項目へ 2 回送ってしまう。 */
  async function save(path: string, method: "PATCH" | "POST", body: Record<string, unknown>): Promise<void> {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setSaving(true);
    const saved = await requestJson<unknown>(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (saved.success) {
      await reload();
    } else {
      setNotice(saved.error.message);
    }
    busy.current = false;
    setSaving(false);
  }

  async function saveStatus(): Promise<void> {
    if (current !== undefined && status !== null) {
      await save(`/api/techs/${current.id}`, "PATCH", { status });
    }
  }

  async function confirm(id: string, patch: Record<string, unknown>): Promise<void> {
    await save(`/api/subcategories/${id}`, "PATCH", patch);
  }

  async function mergeFresh(id: string): Promise<void> {
    if (intoId !== null) {
      await save(`/api/subcategories/${id}/merge`, "POST", { intoId });
    }
  }

  const firstFresh = fresh[0];

  return (
    <Stack gap="lg">
      <Title order={1}>未整理</Title>
      {notice === null ? null : <Text className="note">{notice}</Text>}
      {mobile ? <Text>この幅では管理操作を出しません。</Text> : null}
      <Tabs defaultValue={params.get("tab") === "unclassified" ? "unclassified" : "unrated"}>
        <Tabs.List>
          <Tabs.Tab value="unrated">未評価{tabCount(unrated)}</Tabs.Tab>
          <Tabs.Tab value="unclassified">未分類{tabCount(unclassified)}</Tabs.Tab>
          <Tabs.Tab value="fresh">新しい小分類{tabCount(fresh)}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="unrated">
          {!loaded ? null : current === undefined ? (
            <Text>未評価の技術はありません。</Text>
          ) : (
            <Stack>
              <Text className="current-name">
                {current.name} <Kbd>次へ</Kbd>
              </Text>
              {mobile ? (
                <Text>{nameOf(current.status)}</Text>
              ) : (
                <Stack className="form">
                  <Select
                    label="状態"
                    data={choices.map(({ id, name }) => ({ value: id, label: name }))}
                    value={status}
                    onChange={setStatus}
                  />
                  <Button variant="filled" loading={saving} onClick={() => void saveStatus()}>保存して次へ</Button>
                </Stack>
              )}
            </Stack>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="unclassified">
          {unclassified.length === 0 ? null : (
            <Stack gap={0} className="record-list">
              {unclassified.map((tech) => (
                <Text key={tech.id} className="record-row">
                  <Link to={`/techs/${tech.id}`}>{tech.name}</Link>
                </Text>
              ))}
            </Stack>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="fresh">
          <Stack gap="lg">
            {fresh.length === 0 ? null : (
              <Stack gap={0} className="record-list">
                {fresh.map((item) => (
                  <Text key={item.id} className="record-row">
                    {item.categoryName} / {item.name}
                  </Text>
                ))}
              </Stack>
            )}
            {mobile || firstFresh === undefined ? null : (
              <div className="section-card">
                <Stack className="form">
                  <TextInput label="改名" value={rename} onChange={(event) => setRename(event.currentTarget.value)} />
                  <Button disabled={saving} onClick={() => void confirm(firstFresh.id, { name: rename })}>改名</Button>
                  <Select
                    label="移動先の大分類"
                    data={categories.map((category) => ({ value: category.id, label: category.name }))}
                    value={categoryId}
                    onChange={setCategoryId}
                  />
                  <Button
                    disabled={saving}
                    onClick={() => {
                      if (categoryId !== null) {
                        void confirm(firstFresh.id, { categoryId });
                      }
                    }}
                  >
                    移動
                  </Button>
                  <Select
                    label="統合先"
                    data={mergeTargets
                      .filter((item) => item.id !== firstFresh.id)
                      .map((item) => ({ value: item.id, label: `${item.categoryName} / ${item.name}` }))}
                    value={intoId}
                    onChange={setIntoId}
                  />
                  <Button disabled={saving || intoId === null} onClick={() => void mergeFresh(firstFresh.id)}>統合</Button>
                  <Button disabled={saving} onClick={() => void confirm(firstFresh.id, { reviewed: true })}>確認済み</Button>
                </Stack>
              </div>
            )}
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

