import { Button, Group, Modal, Radio, Stack, Text } from "@mantine/core";
import { useState } from "react";
import type { OverviewSubcategory } from "../shelf";
import { SubcategorySelect } from "./SubcategorySelect";

/** 技術の入った小分類を消す前に、中の技術の置き場所を選ばせる。 */
export function RemoveSubcategory(props: {
  subcategory: OverviewSubcategory;
  categoryName: string;
  onClose: () => void;
  onRemove: (moveTo: { id: string; name: string } | null) => void;
}) {
  const { subcategory } = props;
  const [choice, setChoice] = useState("keep");
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const names = subcategory.techs.slice(0, 4).map((tech) => tech.name).join("、");
  return (
    <Modal
      opened
      onClose={props.onClose}
      title={`「${subcategory.name}」を消しますか?`}
      closeButtonProps={{ "aria-label": "閉じる" }}
      styles={{ content: { overflow: "visible" }, title: { fontWeight: 600 } }}
    >
      <Stack>
        <Text>
          中の技術 {subcategory.techs.length} 件（{names}
          {subcategory.techs.length > 4 ? " など" : ""}）とメモは消えません。置き場所を選んでください。
        </Text>
        <Radio.Group aria-label="技術の置き場所" value={choice} onChange={setChoice}>
          <Stack gap="xs">
            <Radio
              value="keep"
              label={`「${props.categoryName}」に、小分類なしで残す`}
              description="別の小分類にもある技術は、そちらにだけ残ります。"
            />
            <Radio value="move" label="別の小分類へまとめて移す" />
          </Stack>
        </Radio.Group>
        {choice === "move" ? (
          <SubcategorySelect
            label="移す先"
            exceptId={subcategory.id}
            value={target?.id ?? null}
            onChange={setTarget}
          />
        ) : null}
        <Group justify="flex-end">
          <Button onClick={props.onClose}>やめる</Button>
          <Button
            variant="filled"
            color="red"
            disabled={choice === "move" && target === null}
            onClick={() => props.onRemove(choice === "move" ? target : null)}
          >
            消す
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
