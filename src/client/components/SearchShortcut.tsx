import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";

export const SEARCH_FIELD_ID = "stack-search";
export const FOCUS_SEARCH = { focusSearch: true };

const APPLE = /Mac|iPhone|iPad/.test(navigator.platform);
export const SEARCH_SHORTCUT = APPLE ? "⌘K" : "Ctrl+K";

/** どの画面からでも、⌘K(Windows では Ctrl+K)で全体図の検索欄へ移る。 */
export function SearchShortcut() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // Mac の Ctrl+K は、入力欄で行の残りを消す操作なので奪わない。
      const modifier = APPLE ? event.metaKey : event.ctrlKey;
      if (!modifier || event.shiftKey || event.altKey || event.key.toLowerCase() !== "k") {
        return;
      }
      // 別の画面で書きかけの文は、移ると消えるので残す。
      if (pathname !== "/" && isWriting(document.activeElement)) {
        return;
      }
      event.preventDefault();
      if (pathname !== "/") {
        void navigate("/", { state: FOCUS_SEARCH });
        return;
      }
      const field = document.getElementById(SEARCH_FIELD_ID);
      if (field instanceof HTMLInputElement) {
        field.focus();
        field.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, pathname]);
  return null;
}

function isWriting(element: Element | null): boolean {
  return (
    (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) && element.value.length > 0
  );
}
