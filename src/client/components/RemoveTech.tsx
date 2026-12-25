import { Button, Group, Text } from "@mantine/core";
import { useState } from "react";
import type { OverviewSubcategory, OverviewTech } from "../shelf";

/** 技術を押した窓の中の、小分類から外す操作と、技術ごと消す操作。 */
export function RemoveTech(props: {
  tech: OverviewTech;
  /** 押した行の小分類。小分類なしの行では null。 */
  from: OverviewSubcategory | null;
  /** 技術が入っている小分類。 */
  places: readonly OverviewSubcategory[];
  onUnplace: (from: OverviewSubcategory) => void;
  onRemove: () => void;
}) {
  const { tech, from, places } = props;
  const [confirming, setConfirming] = useState(false);
  if (confirming) {
    return (
      <div className="tech-remove" role="group" aria-label={`${tech.name} を消す`}>
        <Text size="sm">
          {places.length > 1
            ? `${places.map((place) => `「${place.name}」`).join("")}のどれからも消えます。`
            : "全体図から消えます。"}
          {tech.memoCount === 0 ? "評価と理由も消えます。" : `評価と理由も消えますが、メモ ${tech.memoCount} 件は残ります。`}
        </Text>
        <Group gap="xs">
          <Button size="xs" color="red" variant="filled" onClick={props.onRemove}>
            消す
          </Button>
          <Button size="xs" autoFocus onClick={() => setConfirming(false)}>
            やめる
          </Button>
        </Group>
      </div>
    );
  }
  return (
    <>
      {from === null || places.length < 2 ? null : (
        <button type="button" className="text-button" onClick={() => props.onUnplace(from)}>
          「{from.name}」から外す
        </button>
      )}
      <button type="button" className="text-button tech-remove-button" onClick={() => setConfirming(true)}>
        {places.length < 2 ? "この技術を消す" : "技術ごと消す"}
      </button>
    </>
  );
}
