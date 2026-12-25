import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { isAbortError, requestJson } from "../api";

export type FoundMemo = {
  id: string;
  title: string;
  memoDate: string | null;
  excerpt: string | null;
};

type MemoSearchPage = { memos: FoundMemo[]; nextCursor: string | null };
type Found = { path: string; q: string; page: MemoSearchPage };

// 履歴の 1 件ごとに、「続きを見る」で足した分も覚える。戻ったときに一覧が短いと、スクロールの位置を戻せない。
const keptResults = new Map<string, Found>();

export type MemoSearch = {
  /** 最後に取れた結果の言葉。次の結果が届くまで、前の結果と組で残る。 */
  q: string;
  memos: FoundMemo[] | null;
  hasMore: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
  retry: () => void;
};

/** メモを言葉とタグで探す。条件が null の間は問い合わせない。 */
export function useMemoSearch(condition: { q: string; tag: string | null } | null): MemoSearch {
  const path = condition === null ? null : searchPath(condition.q, condition.tag);
  const { key } = useLocation();
  const [kept] = useState(() => keptResults.get(key));
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latestPath = useRef(path);
  latestPath.current = path;
  const q = condition?.q ?? "";

  const latest = useRef({ key, found });
  useLayoutEffect(() => {
    latest.current = { key, found };
  }, [key, found]);
  useLayoutEffect(
    () => () => {
      if (latest.current.found !== null) {
        keptResults.set(latest.current.key, latest.current.found);
      }
    },
    [],
  );

  useEffect(() => {
    setError(null);
    if (path === null) {
      setFound(null);
      return;
    }
    if (attempt === 0 && kept?.path === path) {
      setFound(kept);
      return;
    }
    const controller = new AbortController();
    void requestJson<MemoSearchPage>(path, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) {
          return;
        }
        if (result.success) {
          setFound({ path, q, page: result.data });
        } else {
          setFound(null);
          setError(result.error.message);
        }
      })
      .catch((reason: unknown) => {
        if (!isAbortError(reason)) {
          throw reason;
        }
      });
    return () => controller.abort();
  }, [path, q, attempt, kept]);

  async function loadMore(): Promise<void> {
    const cursor = found?.page.nextCursor ?? null;
    // 次の言葉の結果を待つ間は、前の結果の続きを足さない。
    if (path === null || cursor === null || found?.path !== path) {
      return;
    }
    const result = await requestJson<MemoSearchPage>(
      `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams({ cursor }).toString()}`,
    );
    if (latestPath.current !== path) {
      return;
    }
    if (!result.success) {
      setError(result.error.message);
      return;
    }
    setError(null);
    setFound((current) =>
      current?.path === path && current.page.nextCursor === cursor
        ? { path, q, page: { memos: [...current.page.memos, ...result.data.memos], nextCursor: result.data.nextCursor } }
        : current,
    );
  }

  return {
    q: found?.q ?? "",
    memos: found?.page.memos ?? null,
    hasMore: (found?.page.nextCursor ?? null) !== null,
    error,
    loadMore,
    retry: () => setAttempt(attempt + 1),
  };
}

function searchPath(q: string, tag: string | null): string {
  const params = new URLSearchParams();
  if (q.length > 0) {
    params.set("q", q);
  }
  if (tag !== null) {
    params.set("tag", tag);
  }
  return params.size === 0 ? "/api/memos" : `/api/memos?${params.toString()}`;
}
