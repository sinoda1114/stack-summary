import { Group, Kbd, Select, Stack, Text, TextInput, Title } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigationType } from "react-router";
import { isTechStatus, TECH_STATUS_LABELS, TECH_STATUSES, type TechStatus } from "../../shared/labels";
import { isAbortError, requestJson } from "../api";
import { MemoResults } from "../components/MemoResults";
import { SEARCH_FIELD_ID, SEARCH_SHORTCUT } from "../components/SearchShortcut";
import { TechItem } from "../components/TechItem";
import { useIsMobile } from "../hooks/useIsMobile";
import { useKeptView } from "../hooks/useKeptView";
import { useMemoSearch, type MemoSearch } from "../hooks/useMemoSearch";
import { TYPING_PAUSE_MS, useUrlState, useUrlText } from "../hooks/useUrlState";

type OverviewTech = {
  id: string;
  name: string;
  status: TechStatus;
  memoCount: number;
};

// id が null の大分類は、まだ分類していない技術の置き場である。
type OverviewCategory = {
  id: string | null;
  name: string;
  subcategoryCount: number;
  subcategories: {
    id: string;
    name: string;
    techs: OverviewTech[];
  }[];
  ungrouped?: OverviewTech[];
};

type Row = { key: string; label: string | null; subcategoryId: string | null; techs: OverviewTech[] };

const ROW_LIMIT = 5;

export function OverviewPage() {
  const mobile = useIsMobile();
  const [params, update] = useUrlState();
  const urlStatus = params.get("status") ?? "";
  const status = isTechStatus(urlStatus) ? urlStatus : null;
  const tag = params.get("tag");
  const [q, setQ] = useUrlText(params.get("q") ?? "");
  const [searched] = useDebouncedValue(q.trim(), TYPING_PAUSE_MS);
  const [tags, setTags] = useState<string[]>([]);
  const [categories, setCategories] = useState<OverviewCategory[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const statusFilter = useRef<HTMLDivElement>(null);
  const memoHeading = useRef<HTMLHeadingElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  // 状態は技術だけが持つので、状態で絞っている間はメモを出さない。
  const memoSearch = useMemoSearch(searched.length > 0 && status === null ? { q: searched, tag } : null);
  const [openRows, setOpenRows] = useKeptView(
    categories !== null &&
      (searched.length === 0 || status !== null || memoSearch.memos !== null || memoSearch.error !== null),
  );
  const location = useLocation();
  const navigation = useNavigationType();

  useEffect(() => {
    if (navigation === "PUSH" && location.state?.focusSearch === true) {
      searchField.current?.focus({ preventScroll: true });
    }
  }, [location, navigation]);

  useEffect(() => {
    let current = true;
    void requestJson<{ name: string }[]>("/api/tags").then((result) => {
      if (current && result.success) {
        setTags(result.data.map((item) => item.name));
      }
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    const search = new URLSearchParams();
    if (tag !== null) {
      search.set("tag", tag);
    }
    if (searched.length > 0) {
      search.set("q", searched);
    }
    const query = search.size === 0 ? "" : `?${search.toString()}`;
    const controller = new AbortController();
    let current = true;
    void requestJson<OverviewCategory[]>(`/api/overview${query}`, { signal: controller.signal })
      .then((result) => {
        if (!current) {
          return;
        }
        if (!result.success) {
          setLoadError(result.error.message);
          return;
        }
        setLoadError(null);
        setCategories(result.data);
      })
      .catch((error: unknown) => {
        if (!current || isAbortError(error)) {
          return;
        }
        setLoadError("通信に失敗しました");
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [tag, searched, attempt]);

  function toggleRow(key: string): void {
    setOpenRows(openRows.includes(key) ? openRows.filter((item) => item !== key) : [...openRows, key]);
  }

  function applyRating(id: string, next: TechStatus): void {
    if (status !== null && next !== status) {
      // 絞り込みから外れた技術のボタンは消える。キーボードの位置を失わないよう、絞り込みへ移す。
      statusFilter.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    }
    const rate = (techs: OverviewTech[]): OverviewTech[] =>
      techs.map((tech) => (tech.id === id ? { ...tech, status: next } : tech));
    setCategories(
      (current) =>
        current?.map((category) => ({
          ...category,
          subcategories: category.subcategories.map((item) => ({ ...item, techs: rate(item.techs) })),
          ungrouped: rate(category.ungrouped ?? []),
        })) ?? null,
    );
  }

  const filtering = status !== null || tag !== null || searched.length > 0;
  const counts = countByStatus(categories ?? []);
  const unclassified = categories?.find((category) => category.id === null)?.ungrouped?.length ?? 0;
  const shelves = (categories ?? [])
    .filter((category) => category.id !== null || filtering)
    .map((category) => ({ category, rows: shelfRows(category, status) }))
    .filter((shelf) => shelf.rows.length > 0);

  return (
    <Stack gap="md">
      <Title order={1}>全体図</Title>
      {loadError === null ? null : (
        <div className="note" role="alert">
          {loadError}
          {categories === null ? "。" : "。前に読み込んだ内容を表示しています。"}{" "}
          <button type="button" className="text-button" onClick={() => {
              setAttempt(attempt + 1);
              memoSearch.retry();
            }}>
            もう一度読み込む
          </button>
        </div>
      )}
      <Group align="flex-end" gap="md">
        <TextInput
          ref={searchField}
          id={SEARCH_FIELD_ID}
          label="探す"
          placeholder="技術、小分類、メモの言葉"
          className="overview-field overview-search"
          rightSection={mobile || q.length > 0 ? null : <Kbd size="xs">{SEARCH_SHORTCUT}</Kbd>}
          rightSectionWidth={64}
          rightSectionPointerEvents="none"
          value={q}
          onChange={(event) => {
            setQ(event.currentTarget.value);
            update({ q: event.currentTarget.value });
          }}
        />
        <Select
          label="タグ"
          className="overview-field"
          placeholder="すべて"
          clearable
          searchable
          nothingFoundMessage="タグがありません"
          data={tag === null || tags.includes(tag) ? tags : [tag, ...tags]}
          value={tag}
          onChange={(value) => update({ tag: value })}
        />
      </Group>
      <div ref={statusFilter} className="status-filter" role="group" aria-label="状態で絞り込む">
        <button type="button" aria-pressed={status === null} onClick={() => update({ status: null })}>
          すべて {counts.all}
        </button>
        {TECH_STATUSES.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={status === item}
            onClick={() => update({ status: item })}
          >
            {TECH_STATUS_LABELS[item]} {counts[item]}
          </button>
        ))}
      </div>
      {memoSearch.memos === null || memoSearch.memos.length === 0 ? null : (
        <button
          type="button"
          className="text-button overview-jump"
          onClick={() => {
            memoHeading.current?.scrollIntoView({ block: "start" });
            memoHeading.current?.focus({ preventScroll: true });
          }}
        >
          {`メモ ${memoCount(memoSearch)}を見る`}
        </button>
      )}
      {filtering || unclassified === 0 ? null : (
        <div className="overview-note">
          <span>まだ分類していない技術が {unclassified} 件あります</span>
          <Link to="/inbox?tab=unclassified">未整理の一覧を開く</Link>
        </div>
      )}
      {categories === null && loadError === null ? <Text className="meta">読み込み中</Text> : null}
      {categories !== null && loadError === null && shelves.length === 0 && (filtering || unclassified === 0) ? (
        <Text>当てはまる技術はありません</Text>
      ) : null}
      <div className="shelves">
        {shelves.map(({ category, rows }) => (
          <section key={category.id ?? "unclassified"} className="shelf">
            <Title order={2}>
              {category.name} <small>{uniqueTechs(rows).size}</small>
            </Title>
            {rows.map((row) => {
              const rowKey = `${category.id}/${row.key}`;
              const open = openRows.includes(rowKey);
              const foldable = !filtering && row.techs.length > ROW_LIMIT;
              const visible = foldable && !open ? row.techs.slice(0, ROW_LIMIT) : row.techs;
              return (
                <div key={row.key} className="shelf-row">
                  {row.label === null ? null : (
                    <Text className="shelf-label">
                      {row.subcategoryId === null ? (
                        row.label
                      ) : (
                        <Link to={`/subcategories/${row.subcategoryId}`}>{row.label}</Link>
                      )}
                    </Text>
                  )}
                  <div className="shelf-techs">
                    {visible.map((tech) => (
                      <TechItem
                        key={tech.id}
                        id={tech.id}
                        name={tech.name}
                        status={tech.status}
                        readOnly={mobile}
                        onRated={(next) => applyRating(tech.id, next)}
                      />
                    ))}
                    {foldable ? (
                      <button
                        type="button"
                        className="text-button shelf-more"
                        aria-expanded={open}
                        aria-label={`${row.label ?? category.name} ${open ? "を閉じる" : `の ほか ${row.techs.length - ROW_LIMIT} 件`}`}
                        onClick={() => toggleRow(rowKey)}
                      >
                        {open ? "閉じる" : `ほか ${row.techs.length - ROW_LIMIT}`}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>
      {searched.length === 0 || status !== null || (loadError !== null && memoSearch.memos === null) ? null : (
        <section>
          <Title ref={memoHeading} className="memo-heading" order={2} tabIndex={-1} mb="sm">
            メモ {memoSearch.memos === null ? null : <small className="meta">{memoCount(memoSearch)}</small>}
          </Title>
          <MemoResults search={memoSearch} />
        </section>
      )}
    </Stack>
  );
}

function memoCount(search: MemoSearch): string {
  return `${search.memos?.length ?? 0}${search.hasMore ? " 件以上" : " 件"}`;
}

function shelfRows(category: OverviewCategory, status: TechStatus | null): Row[] {
  const loose = category.ungrouped ?? [];
  // 中身が 1 種類の大分類では、小分類名を出さない(FR-27)。
  const named = category.subcategoryCount !== 1 || loose.length > 0;
  const rows: Row[] = category.subcategories.map((item) => ({
    key: item.id,
    label: named ? item.name : null,
    subcategoryId: item.id,
    techs: item.techs,
  }));
  rows.push({
    key: "ungrouped",
    label: rows.some((row) => row.techs.length > 0) ? "小分類なし" : null,
    subcategoryId: null,
    techs: loose,
  });
  return rows
    .map((row) => ({
      ...row,
      techs: row.techs.filter((tech) => status === null || tech.status === status),
    }))
    .filter((row) => row.techs.length > 0);
}

function uniqueTechs(groups: readonly { techs: readonly OverviewTech[] }[]): Map<string, OverviewTech> {
  return new Map(groups.flatMap((group) => group.techs).map((tech) => [tech.id, tech]));
}

function countByStatus(categories: readonly OverviewCategory[]): Record<TechStatus | "all", number> {
  const techs = uniqueTechs(
    categories.flatMap((category) => [...category.subcategories, { techs: category.ungrouped ?? [] }]),
  );
  const counts = { all: techs.size, adopted: 0, want_to_try: 0, watching: 0, rejected: 0, unrated: 0 };
  for (const tech of techs.values()) {
    counts[tech.status] += 1;
  }
  return counts;
}
