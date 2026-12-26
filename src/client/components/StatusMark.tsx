import { Badge } from "@mantine/core";
import {
  IMPORT_STATUS_LABELS,
  type ImportStatusLabel,
  type TechStatus,
} from "../../shared/labels";
import { IMPORT_STATUS_COLOR, statusColor } from "../statusColor";
import { useStatuses } from "../statuses";

export function TechStatusMark(props: { status: TechStatus }) {
  const { find, nameOf } = useStatuses();
  const item = find(props.status);
  return (
    <Badge color={item === undefined ? "ash" : statusColor(item)} variant={item === undefined ? "outline" : "light"}>
      {nameOf(props.status)}
    </Badge>
  );
}

export function ImportStatusMark(props: { status: ImportStatusLabel }) {
  return (
    <Badge color={IMPORT_STATUS_COLOR[props.status]} variant="light">
      {IMPORT_STATUS_LABELS[props.status]}
    </Badge>
  );
}
