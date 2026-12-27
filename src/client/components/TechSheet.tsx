import { Drawer } from "@mantine/core";
import { useRef, useState, type PointerEvent } from "react";
import { Link } from "react-router";
import { useTechNote } from "../hooks/useTechNote";
import type { Mark } from "../mark";
import type { OverviewTech } from "../shelf";
import { MarkCells } from "./MarkCells";
import { SiteLink } from "./SiteLink";
import { TechExcerpt } from "./TechExcerpt";

/** これより下へ引いて離すと閉じる。 */
const CLOSE_DISTANCE = 60;

/** スマホ幅で技術をタップしたときに下から開く窓。null なら閉じる。 */
export function TechSheet(props: {
  tech: OverviewTech | null;
  /** 保存の失敗。画面の下の知らせは、この窓に隠れる。 */
  error: string | null;
  onPick: (tech: OverviewTech, mark: Mark) => void;
  onClose: () => void;
}) {
  const { tech, onPick, onClose } = props;
  // 閉じる動きの間も中身を出しておく。
  const [shown, setShown] = useState(tech);
  if (tech !== null && tech !== shown) {
    setShown(tech);
  }
  const content = useRef<HTMLDivElement>(null);
  const pulledFrom = useRef<number | null>(null);

  function pull(event: PointerEvent<HTMLElement>): void {
    if (pulledFrom.current !== null && content.current !== null) {
      content.current.style.translate = `0 ${Math.max(0, event.clientY - pulledFrom.current)}px`;
    }
  }

  function release(event: PointerEvent<HTMLElement>): void {
    const from = pulledFrom.current;
    pulledFrom.current = null;
    if (from === null || content.current === null) {
      return;
    }
    content.current.style.translate = "";
    if (event.type === "pointerup" && event.clientY - from > CLOSE_DISTANCE) {
      onClose();
    }
  }

  return (
    <Drawer.Root opened={tech !== null} onClose={onClose} position="bottom" size="auto" zIndex={250}>
      <Drawer.Overlay backgroundOpacity={0.24} />
      <Drawer.Content ref={content} classNames={{ content: "tech-sheet" }}>
        <Drawer.Header
          className="tech-sheet-head"
          onPointerDown={(event) => {
            if (event.isPrimary && !(event.target instanceof Element && event.target.closest("button") !== null)) {
              event.currentTarget.setPointerCapture(event.pointerId);
              pulledFrom.current = event.clientY;
            }
          }}
          onPointerMove={pull}
          onPointerUp={release}
          onPointerCancel={release}
        >
          <Drawer.Title>{shown?.name}</Drawer.Title>
          <Drawer.CloseButton size={44} aria-label="閉じる" />
        </Drawer.Header>
        <Drawer.Body>
          {shown === null ? null : (
            <>
              <About key={shown.id} tech={shown} />
              <MarkCells tech={shown} hot={null} onPick={(mark) => onPick(shown, mark)} />
              {props.error === null ? null : (
                <p className="note tech-sheet-error" role="alert">
                  {props.error}
                </p>
              )}
            </>
          )}
        </Drawer.Body>
      </Drawer.Content>
    </Drawer.Root>
  );
}

function About({ tech }: { tech: OverviewTech }) {
  const note = useTechNote(tech.id);
  return (
    <>
      <div className="tech-sheet-note">
        <TechExcerpt note={note} />
      </div>
      <div className="rate-links tech-sheet-links">
        <SiteLink url={tech.siteUrl} />
        <Link to={`/techs/${tech.id}`}>詳しく見る</Link>
      </div>
    </>
  );
}
