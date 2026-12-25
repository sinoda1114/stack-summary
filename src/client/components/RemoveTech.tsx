import { Button, Group, Text } from "@mantine/core";
import { useState } from "react";
import type { OverviewSubcategory, OverviewTech } from "../shelf";

/** 技術を押した窓の中の、小分類から外す操作と、技術ごと消す操作。 */
export function RemoveTech(props: {
  tech: OverviewTech;
  /** 押した行の小分類。小分類なしの行では null。 */
  from: OverviewSubcategory | null;
  onUnplace: (from: OverviewSubcategory) => void;
  onRemove: () => void;
}) {
  const { tech, from } = props;
  const [confirming, setConfirming] = useState(false);
  if (confirming) {
    return (
      <div className="tech-remove" role="group" aria-label={`${tech.name} を消す`}>
        <Text size="sm">
          どの小分類からも消えます。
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
      {from === null ? null : (
        <button type="button" className="text-button" onClick={() => props.onUnplace(from)}>
          「{from.name}」から外す
        </button>
      )}
      <button type="button" className="text-button tech-remove-button" onClick={() => setConfirming(true)}>
        技術ごと消す
      </button>
    </>
  );
}
