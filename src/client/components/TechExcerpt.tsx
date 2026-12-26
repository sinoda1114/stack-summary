import { Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { requestJson } from "../api";
import { shorten } from "../format";

type TechNote = {
  reason: string | null;
  memos: { title: string; body: string; memoDate: string | null }[];
};

/** 技術の説明。自分が書いた理由を先に見せ、無ければ最新のメモの出だしを見せる。 */
export function TechExcerpt({ techId }: { techId: string }) {
  const [note, setNote] = useState<TechNote | "failed" | null>(null);

  useEffect(() => {
    let current = true;
    void requestJson<TechNote>(`/api/techs/${techId}`).then((result) => {
      if (current) {
        setNote(result.success ? result.data : "failed");
      }
    });
    return () => {
      current = false;
    };
  }, [techId]);

  if (note === null) {
    return <Text className="meta">読み込み中</Text>;
  }
  if (note === "failed") {
    return <Text className="meta">メモを読み込めませんでした</Text>;
  }
  if (note.reason !== null && note.reason.length > 0) {
    return <p className="tech-excerpt">{shorten(note.reason)}</p>;
  }
  const memo = note.memos[0];
  if (memo === undefined) {
    return <Text className="meta">メモはまだありません</Text>;
  }
  return (
    <p className="tech-excerpt">
      {shorten(memo.body.length > 0 ? memo.body : memo.title)}
      <small>{memo.memoDate === null ? "最新のメモから" : `${memo.memoDate} のメモから`}</small>
    </p>
  );
}
