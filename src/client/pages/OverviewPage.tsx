import { Button, Group, Kbd, Select, Stack, Text, TextInput, Title } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigationType } from "react-router";
import { type TechStatus } from "../../shared/labels";
import { isAbortError, requestJson } from "../api";
import { MarkBar } from "../components/MarkBar";
import { MarkMenu } from "../components/MarkMenu";
import { MarkPalette } from "../components/MarkPalette";
import { MemoResults } from "../components/MemoResults";
import { SEARCH_FIELD_ID, SEARCH_SHORTCUT } from "../components/SearchShortcut";
import { EditNoticeBar } from "../components/EditNoticeBar";
import { Shelf } from "../components/Shelf";
import { StatusIcon } from "../components/StatusIcon";
import { TechSheet } from "../components/TechSheet";
import { ViewSwitch } from "../components/ViewSwitch";
import { useIsMobile } from "../hooks/useIsMobile";
import { useKeptView } from "../hooks/useKeptView";
import { useMemoSearch, type MemoSearch } from "../hooks/useMemoSearch";
import { useShelfDrag } from "../hooks/useShelfDrag";
import { useShelfEditor } from "../hooks/useShelfEditor";
import { useStarOrder } from "../hooks/useStarOrder";
import { useTouchMarks } from "../hooks/useTouchMarks";
import { TYPING_PAUSE_MS, useUrlState, useUrlText } from "../hooks/useUrlState";
import { hasMark, toggledMark, type Mark } from "../mark";
import { useStatuses } from "../statuses";
import { emptyKey, shelfRows, techsById, type OverviewCategory, type OverviewTech } from "../shelf";
import { onTabReturn } from "../tabReturn";

export function OverviewPage() {
  const mobile = useIsMobile();
  const [params, update] = useUrlState();
  const urlStatus = params.get("status") ?? "";
  const { choices, settled: statusesSettled, error: statusError, reload: reloadStatuses } = useStatuses();
  // 足した状態の id は、一覧を読み終えるまで確かめられないので、それまでは URL のとおりに絞る。
  const status = urlStatus.length > 0 && (!statusesSettled || choices.some((choice) => choice.id === urlStatus)) ? urlStatus : null;
  const tag = params.get("tag");
  const [q, setQ] = useUrlText(params.get("q") ?? "");
  const [searched] = useDebouncedValue(q.trim(), TYPING_PAUSE_MS);
  const [tags, setTags] = useState<string[]>([]);
  const [categories, setCategories] = useState<OverviewCategory[] | null>(null);
  // 読み込んである内容が、言葉かタグで絞ったものか。絞り込みを外した直後は、まだ前の内容が残っている。
  const [partial, setPartial] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const editor = useShelfEditor(categories, setCategories, () => setAttempt((count) => count + 1));
  const { settled, editCount } = editor;
  const starOrder = useStarOrder();
  const [menu, setMenu] = useState<{
    techId: string;
    at: { x: number; y: number };
    openPlace: () => void;
    detail: boolean;
  } | null>(null);
  const techs = techsById(categories ?? []);
  const menuTech = menu === null ? undefined : techs.get(menu.techId);
  const { marking, setMarking, actions: touchActions, kept, keep } = useTouchMarks({ enabled: mobile, filter: status, onPanel: starOrder.onTouchPanel });
  const markingId = marking === null ? null : marking.techId;
  const markingGone = markingId !== null && categories !== null && !techs.has(markingId);
  useEffect(() => {
    if (markingGone) {
      setMarking(null);
    }
  }, [markingGone, setMarking]);
  const paletteTech = marking?.kind === "palette" ? techs.get(marking.techId) : undefined;
  const startDrag = useShelfDrag(editor.drop);
  const statusFilter = useRef<HTMLDivElement>(null);
  const memoHeading = useRef<HTMLHeadingElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  // 状態は技術だけが持つので、状態で絞っている間はメモを出さない。
  const searchesMemos = searched.length > 0 && status === null;
  const memoSearch = useMemoSearch(searchesMemos ? { q: searched, tag } : null);
  const [toggledRows, setToggledRows] = useKeptView(
    categories !== null &&
      (!searchesMemos || memoSearch.memos !== null || memoSearch.error !== null),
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

  // 「別ページで開く」の先で変えた状態を、古い値で上書きしたり、「元に戻す」で消したりしないようにする。
  useEffect(() => onTabReturn(() => setAttempt((count) => count + 1)), []);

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
    const editsBefore = editCount();
    void settled()
      .then(() => requestJson<OverviewCategory[]>(`/api/overview${query}`, { signal: controller.signal }))
      .then((result) => {
        if (!current) {
          return;
        }
        if (editCount() !== editsBefore) {
          // 読んでいる間に編集があった。古い内容で上書きせず、保存の後に読み直す。
          setAttempt((count) => count + 1);
          return;
        }
        if (!result.success) {
          setLoadError(result.error.message);
          return;
        }
        setLoadError(null);
        setCategories(result.data);
        setPartial(query.length > 0);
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
    setToggledRows(toggledRows.includes(key) ? toggledRows.filter((item) => item !== key) : [...toggledRows, key]);
  }

  function setStars(tech: OverviewTech, stars: number, byKeyboard: boolean): void {
    starOrder.hold(tech, byKeyboard);
    editor.setStars(tech, stars);
  }

  /** スマホ幅での付け方。1 回で決まるので、スターを付けたときも元に戻せるようにする。closed は、選ぶと同時に閉じたとき。 */
  function toggleMark(techId: string, chosen: Mark, closed = false): void {
    const tech = techs.get(techId);
    if (tech === undefined) {
      return;
    }
    const mark = toggledMark(tech, chosen);
    if (hasMark(tech, mark)) {
      return;
    }
    if ("stars" in mark) {
      const change = () => editor.setStars(tech, mark.stars, true);
      if (closed) {
        starOrder.placeNow(tech, change);
      } else {
        starOrder.hold(tech, false);
        change();
      }
    } else if (marking === null || marking.kind === "palette") {
      setStatus(tech, mark.status);
    } else {
      keep(techId);
      editor.setStatus(tech, mark.status);
    }
  }

  function setStatus(tech: OverviewTech, next: TechStatus): void {
    if (status !== null && next !== status) {
      // 絞り込みから外れた技術のボタンは消える。キーボードの位置を失わないよう、絞り込みへ移す。
      statusFilter.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    editor.setStatus(tech, next);
  }

  function applyMark(techId: string, mark: Mark): void {
    const tech = techs.get(techId);
    if (tech === undefined) {
      return;
    }
    if ("stars" in mark) {
      if (mark.stars !== tech.stars) {
        setStars(tech, mark.stars, false);
      }
    } else if (mark.status !== tech.status) {
      setStatus(tech, mark.status);
    }
  }

  const filtering = status !== null || tag !== null || searched.length > 0;
  const counts = countByStatus(techs);
  const unclassified = categories?.find((category) => category.id === null)?.ungrouped.length ?? 0;
  // 絞り込み中は一部の技術しか見えず、小分類の並びを決められない。
  const arrangeable = !mobile && !filtering && !partial;
  const shelves = (categories ?? [])
    .filter((category) => category.id !== null || filtering)
    .map((category) => {
      const showsEmpty = arrangeable && toggledRows.includes(emptyKey(category.id));
      return { category, rows: shelfRows(category, status, showsEmpty, starOrder.starsForOrder, kept) };
    })
    .filter((shelf) => shelf.rows.length > 0);

  return (
    <Stack gap="md">
      <Group gap="md">
        <Title order={1}>全体図</Title>
        <ViewSwitch view="list" />
      </Group>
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
      {statusError === null ? null : (
        <Group gap="xs">
          <Text className="note">状態の名前とアイコンを読み込めませんでした。{statusError}</Text>
          <Button size="xs" onClick={() => void reloadStatuses()}>
            状態を読み込み直す
          </Button>
        </Group>
      )}
      <div ref={statusFilter} className="status-filter" role="group" aria-label="状態で絞り込む">
        <button type="button" aria-pressed={status === null} onClick={() => update({ status: null })}>
          すべて {techs.size}
        </button>
        {choices.map(({ id: item, name }) => (
          <button
            key={item}
            type="button"
            aria-pressed={status === item}
            onClick={() => update({ status: item })}
          >
            <StatusIcon status={item} />
            {name} {counts.get(item) ?? 0}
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
      <div className="shelves" onPointerDown={arrangeable ? startDrag : undefined}>
        {shelves.map(({ category, rows }) => (
          <Shelf
            key={category.id ?? "unclassified"}
            category={category}
            rows={rows}
            filtering={filtering}
            toggledRows={toggledRows}
            onToggleRow={toggleRow}
            onStars={setStars}
            onRated={setStatus}
            onMenu={(techId, at, openPlace, detail) => setMenu({ techId, at, openPlace, detail })}
            starOrder={starOrder}
            editor={editor}
            touch={mobile ? touchActions : null}
            arrangeable={arrangeable}
          />
        ))}
      </div>
      {!searchesMemos || (loadError !== null && memoSearch.memos === null) ? null : (
        <section>
          <Title ref={memoHeading} className="memo-heading" order={2} tabIndex={-1} mb="sm">
            メモ {memoSearch.memos === null ? null : <small className="meta">{memoCount(memoSearch)}</small>}
          </Title>
          <MemoResults search={memoSearch} />
        </section>
      )}
      {mobile ? (
        <>
          <TechSheet
            tech={marking?.kind === "sheet" ? (techs.get(marking.techId) ?? null) : null}
            error={editor.notice?.failed === true ? editor.notice.text : null}
            onPick={(tech, mark) => toggleMark(tech.id, mark)}
            onClose={() => setMarking(null)}
          />
          {marking?.kind !== "palette" || paletteTech === undefined ? null : (
            <MarkPalette
              tech={paletteTech}
              at={marking.at}
              onPick={(mark, closed) => toggleMark(paletteTech.id, mark, closed)}
              onClose={() => setMarking(null)}
            />
          )}
        </>
      ) : (
        <MarkBar onMark={applyMark} />
      )}
      {mobile || menu === null || menuTech === undefined ? null : (
        <MarkMenu
          tech={menuTech}
          at={menu.at}
          onPanel={starOrder.onPanel}
          onMark={(mark) => applyMark(menuTech.id, mark)}
          startsWithDetail={menu.detail}
          onPlace={menu.openPlace}
          onClose={() => setMenu(null)}
        />
      )}
      <EditNoticeBar notice={editor.notice} onUndo={editor.undo} onDismiss={editor.dismiss} />
    </Stack>
  );
}

function memoCount(search: MemoSearch): string {
  return `${search.memos?.length ?? 0}${search.hasMore ? " 件以上" : " 件"}`;
}

function countByStatus(techs: ReadonlyMap<string, OverviewTech>): Map<TechStatus, number> {
  const counts = new Map<TechStatus, number>();
  for (const tech of techs.values()) {
    counts.set(tech.status, (counts.get(tech.status) ?? 0) + 1);
  }
  return counts;
}
