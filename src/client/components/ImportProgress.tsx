import { Button, Stack, Table, Text } from "@mantine/core";
import { useState } from "react";
import type { ImportItem } from "../api";
import { formatDate } from "../format";
import { ImportStatusMark } from "./StatusMark";

export function ImportProgress(props: {
  rows: readonly ImportItem[];
  /** 閲覧だけの幅では null。 */
  onRetry: ((item: ImportItem) => Promise<void>) | null;
}) {
  const { onRetry } = props;
  const [retrying, setRetrying] = useState<string | null>(null);

  async function retry(item: ImportItem, run: (item: ImportItem) => Promise<void>): Promise<void> {
    setRetrying(item.id);
    try {
      await run(item);
    } finally {
      setRetrying(null);
    }
  }

  if (props.rows.length === 0) {
    return <Text>取り込み履歴はまだありません。</Text>;
  }
  return (
    <Table>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>状態</Table.Th>
          <Table.Th>取り込んだ日</Table.Th>
          <Table.Th>出典</Table.Th>
          <Table.Th>メモ</Table.Th>
          <Table.Th>対象外</Table.Th>
          <Table.Th>エラー</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {props.rows.map((row) => (
          <Table.Tr key={row.id}>
            <Table.Td>
              <ImportStatusMark status={row.status} />
            </Table.Td>
            <Table.Td>{formatDate(row.createdAt)}</Table.Td>
            <Table.Td>{row.sourceLabel}</Table.Td>
            <Table.Td>{row.memoCount}</Table.Td>
            <Table.Td>{row.skippedCount}</Table.Td>
            <Table.Td>
              <Stack gap="xs" align="flex-start">
                {row.error}
                {row.status !== "failed" || onRetry === null ? null : (
                  <Button size="xs" loading={retrying === row.id} disabled={retrying !== null} onClick={() => void retry(row, onRetry)}>
                    もう一度処理する
                  </Button>
                )}
              </Stack>
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}
