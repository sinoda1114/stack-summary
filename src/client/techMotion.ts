const MOVE_MS = 240;
const COLOR_MS = 450;
const MOTION = "tech-motion";

type Paint = { backgroundColor: string; color: string };

/**
 * 並びを変える change を、技術が元の場所から滑って見えるように行う。
 * painted の技術は、動いている間は元の色のままにし、着いてから新しい色へゆっくり変える。
 */
export function moveTechs(techIds: Iterable<string>, change: () => void, painted: string | null = null): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    change();
    return;
  }
  const rows = new Set([...techIds].flatMap((id) => buttonsOf(id).map((button) => button.closest("[data-row]"))));
  const buttons = [...rows].flatMap((row) => [...(row?.querySelectorAll<HTMLElement>("[data-tech]") ?? [])]);
  const from = new Map(buttons.map((button) => [button, button.getBoundingClientRect()]));
  const paints = new Map((painted === null ? [] : buttonsOf(painted)).flatMap(coloredParts).map((part) => [part, paintOf(part)]));

  change();

  for (const button of [...buttons, ...paints.keys()]) {
    // 動いている途中なら、今見えている場所から動かし直す。
    for (const animation of button.getAnimations?.() ?? []) {
      if (animation.id === MOTION) {
        animation.cancel();
      }
    }
  }
  const moves = [...from].flatMap(([button, before]) => {
    const after = button.getBoundingClientRect();
    const x = before.left - after.left;
    const y = before.top - after.top;
    return button.isConnected && (Math.abs(x) >= 1 || Math.abs(y) >= 1) ? [{ button, x, y }] : [];
  });
  const colors = [...paints].filter(([part]) => part.isConnected).map(([part, before]) => ({ part, before, after: paintOf(part) }));
  for (const { button, x, y } of moves) {
    const lifted = button.dataset.tech === painted ? { zIndex: 1 } : {};
    button.animate?.([{ translate: `${x}px ${y}px`, ...lifted }, { translate: "0 0", ...lifted }], {
      id: MOTION,
      duration: MOVE_MS,
      easing: "cubic-bezier(0.2, 0, 0, 1)",
    });
  }
  const delay = moves.some(({ button }) => button.dataset.tech === painted) ? MOVE_MS : 0;
  for (const { part, before, after } of colors) {
    part.animate?.([before, after], { id: MOTION, delay, duration: COLOR_MS, easing: "ease-out", fill: "backwards" });
  }
}

/** 同じ技術が、別の小分類にも並ぶ。 */
function buttonsOf(techId: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[data-row] [data-tech]")].filter((button) => button.dataset.tech === techId);
}

/** 状態のアイコンの色も、背景に合わせて変わる。 */
function coloredParts(button: HTMLElement): Element[] {
  return [button, ...button.querySelectorAll(".status-icon")];
}

function paintOf(element: Element): Paint {
  const { backgroundColor, color } = getComputedStyle(element);
  return { backgroundColor, color };
}
