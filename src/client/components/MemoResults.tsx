import { Button, Highlight, Stack, Text } from "@mantine/core";
import { Link } from "react-router";
import type { MemoSearch } from "../hooks/useMemoSearch";

/** 見つかったメモの一覧。言葉で探したときは、当たった場所の前後も見せる。 */
export function MemoResults(props: { search: MemoSearch }) {
  const { q, memos, hasMore, error, loadMore, retry } = props.search;
  return (
    <Stack gap="sm" align="flex-start">
      {error === null ? null : (
        <div className="note" role="alert">
          <span>{error}</span>{" "}
          <button type="button" className="text-button" onClick={memos === null ? retry : () => void loadMore()}>
            もう一度読み込む
          </button>
        </div>
      )}
      {memos === null && error === null ? <Text className="meta">読み込み中</Text> : null}
      {memos?.length === 0 ? <Text>当てはまるメモはありません</Text> : null}
      {memos === null || memos.length === 0 ? null : (
        <Stack gap={0} className="record-list" w="100%">
          {memos.map((memo) => (
            <div key={memo.id} className="record-row">
              <Link to={`/memos/${memo.id}`}>
                <span className="record-date">{memo.memoDate ?? "日付なし"}</span>{" "}
                <span className="record-text">
                  <Highlight component="span" inherit highlight={q} accentInsensitive={false}>
                    {memo.title}
                  </Highlight>
                  {memo.excerpt === null || memo.excerpt.length === 0 ? null : (
                    <Highlight component="small" inherit highlight={q} accentInsensitive={false}>
                      {memo.excerpt}
                    </Highlight>
                  )}
                </span>
              </Link>
            </div>
          ))}
        </Stack>
      )}
      {hasMore ? <Button onClick={() => void loadMore()}>続きを見る</Button> : null}
    </Stack>
  );
}
