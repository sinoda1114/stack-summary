import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { TECH_STATUS_LABELS, type TechStatus } from "../shared/labels";
import { BUILT_IN_STATUSES, type CountedStatus } from "../shared/statuses";
import { requestJson } from "./api";

type StatusBook = {
  /** 名前とアイコンのある状態。未評価は含まない。 */
  items: readonly CountedStatus[];
  /** 技術に選べる状態。最後に未評価を足したもの。 */
  choices: readonly { id: TechStatus; name: string }[];
  nameOf: (id: TechStatus) => string;
  find: (id: TechStatus) => CountedStatus | undefined;
  /** 一度でも読み込みを終えたか。失敗も含む。 */
  settled: boolean;
  error: string | null;
  reload: () => Promise<void>;
};

const BUILT_IN = BUILT_IN_STATUSES.map((item) => ({ ...item, count: 0 }));

const StatusContext = createContext<StatusBook>(bookOf(BUILT_IN, true, null, async () => undefined));

/** 状態の名前とアイコンを、どの画面からも引けるようにする。 */
export function StatusProvider(props: { children: ReactNode }) {
  const [items, setItems] = useState<readonly CountedStatus[]>(BUILT_IN);
  const [settled, setSettled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const result = await requestJson<CountedStatus[]>("/api/statuses");
    if (result.success) {
      setItems(result.data);
    }
    setError(result.success ? null : result.error.message);
    setSettled(true);
  }, []);

  useEffect(() => {
    void reload();
    // 別の端末で足した状態を、開いたままの画面に戻ったときに取り込む。
    const refresh = () => {
      if (document.visibilityState === "visible") {
        void reload();
      }
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [reload]);

  const book = useMemo(() => bookOf(items, settled, error, reload), [items, settled, error, reload]);
  return <StatusContext value={book}>{props.children}</StatusContext>;
}

export function useStatuses(): StatusBook {
  return useContext(StatusContext);
}

function bookOf(
  items: readonly CountedStatus[],
  settled: boolean,
  error: string | null,
  reload: () => Promise<void>,
): StatusBook {
  const choices = [...items, { id: "unrated", name: TECH_STATUS_LABELS.unrated }];
  return {
    items,
    choices,
    nameOf: (id) => choices.find((choice) => choice.id === id)?.name ?? "名前を読み込めない状態",
    find: (id) => items.find((item) => item.id === id),
    settled,
    error,
    reload,
  };
}
