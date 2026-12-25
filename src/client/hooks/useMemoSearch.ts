import { useEffect, useRef, useState } from "react";
import { isAbortError, requestJson } from "../api";

export type FoundMemo = {
  id: string;
  title: string;
  memoDate: string | null;
  excerpt: string | null;
};

type MemoSearchPage = { memos: FoundMemo[]; nextCursor: string | null };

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
  const [found, setFound] = useState<{ q: string; page: MemoSearchPage } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latestPath = useRef(path);
  latestPath.current = path;
  const q = condition?.q ?? "";

  useEffect(() => {
    setError(null);
    if (path === null) {
      setFound(null);
      return;
    }
    const controller = new AbortController();
    void requestJson<MemoSearchPage>(path, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) {
          return;
        }
        if (result.success) {
          setFound({ q, page: result.data });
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
  }, [path, q, attempt]);

  async function loadMore(): Promise<void> {
    const cursor = found?.page.nextCursor ?? null;
    if (path === null || cursor === null) {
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
      current?.page.nextCursor === cursor
        ? { q, page: { memos: [...current.page.memos, ...result.data.memos], nextCursor: result.data.nextCursor } }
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
