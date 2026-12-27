import { VisuallyHidden } from "@mantine/core";
import type { OverviewTech } from "../shelf";
import { StatusIcon } from "./StatusIcon";

export function TechName(props: { tech: OverviewTech }) {
  const { name, status, stars } = props.tech;
  return (
    <>
      <span>{name}</span>
      {" "}
      <StatusIcon status={status} stars={stars} labelled />
      {stars === 0 ? null : (
        <>
          {" "}
          <VisuallyHidden>スター {stars}</VisuallyHidden>
        </>
      )}
    </>
  );
}
