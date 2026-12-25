import { Stack, Text, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { TechStatus } from "../../shared/labels";
import { requestJson } from "../api";
import { shorten } from "../format";
import { TechStatusMark } from "./StatusMark";

type Peers = {
  name: string;
  techs: { id: string; name: string; status: TechStatus; reason: string | null; memoCount: number }[];
};

const PEER_LIMIT = 5;

/** 同じ小分類にある、代わりに選べる技術。評価したものとメモの多いものを先に出す。 */
export function SubcategoryPeers(props: { subcategoryId: string; techId: string }) {
  const { subcategoryId, techId } = props;
  const [peers, setPeers] = useState<Peers | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void requestJson<Peers>(`/api/subcategories/${subcategoryId}`).then((result) => {
      if (!current) {
        return;
      }
      setPeers(result.data);
      setError(result.success ? null : result.error.message);
    });
    return () => {
      current = false;
    };
  }, [subcategoryId]);

  if (error !== null) {
    return <Text className="note">{error}</Text>;
  }
  if (peers === null) {
    return null;
  }
  const others = peers.techs
    .filter((tech) => tech.id !== techId)
    .sort(
      (left, right) =>
        Number(left.status === "unrated") - Number(right.status === "unrated") || right.memoCount - left.memoCount,
    );
  if (others.length === 0) {
    return null;
  }

  return (
    <section>
      <Title order={2} mb="sm">
        代わりに選べる技術 <small className="meta">{peers.name}</small>
      </Title>
      <Stack gap="xs">
        <Stack gap={0} className="record-list">
          {others.slice(0, PEER_LIMIT).map((tech) => (
            <div key={tech.id} className="record-row">
              <Link to={`/techs/${tech.id}`}>
                <span className="record-text">
                  {tech.name} {tech.status === "unrated" ? null : <TechStatusMark status={tech.status} />}
                  {tech.reason === null || tech.reason.length === 0 ? null : <small>{shorten(tech.reason)}</small>}
                </span>
              </Link>
            </div>
          ))}
        </Stack>
        <Link to={`/subcategories/${subcategoryId}`}>{peers.techs.length} 件を並べて比べる</Link>
      </Stack>
    </section>
  );
}
