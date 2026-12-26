import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useMediaQuery } from "@mantine/hooks";
import { Link, NavLink, useLocation } from "react-router";
import { onDataChanged, requestJson } from "../api";

const NARROW_NAV_QUERY = "(max-width: 768px)";

type NavIconName = "grid" | "relations" | "import" | "memo" | "inbox" | "taxonomy" | "settings" | "export";

type NavScreen = { label: string; to: string; icon: NavIconName };

const IMPORT_SCREEN: NavScreen = { label: "取り込む", to: "/imports", icon: "import" };
const INBOX_SCREEN: NavScreen = { label: "未整理", to: "/inbox", icon: "inbox" };

const VIEW_SCREENS: NavScreen[] = [
  { label: "全体図", to: "/", icon: "grid" },
  { label: "関係", to: "/relations", icon: "relations" },
  { label: "メモ", to: "/memos", icon: "memo" },
];

const SETTING_SCREENS: NavScreen[] = [
  { label: "分類の設定", to: "/taxonomy", icon: "taxonomy" },
  { label: "全体図の設定", to: "/settings", icon: "settings" },
  { label: "書き出し", to: "/export", icon: "export" },
];

const NAV_SCREENS = [IMPORT_SCREEN, ...VIEW_SCREENS, INBOX_SCREEN, ...SETTING_SCREENS];

const DETAIL_SCREENS = [
  { label: "メモ", prefix: "/memos/" },
  { label: "技術", prefix: "/techs/" },
  { label: "小分類", prefix: "/subcategories/" },
];

function canonicalPath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.replace(/\/+$/, "");
  }
  return pathname;
}

function screenName(pathname: string): string {
  const path = canonicalPath(pathname);
  return (
    NAV_SCREENS.find((screen) => screen.to === path)?.label ??
    DETAIL_SCREENS.find((screen) => path.startsWith(screen.prefix))?.label ??
    "全体図"
  );
}

export function AppNav() {
  const mobile = useMediaQuery(NARROW_NAV_QUERY, false, { getInitialValueInEffect: false });
  const { pathname } = useLocation();
  const unclassified = useUnclassifiedCount(pathname);
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);
  const open = mobile && openedAt === pathname;
  if (openedAt !== null && !open) {
    setOpenedAt(null);
  }

  useEffect(() => {
    if (wasOpen.current && !open) {
      menuRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const background = [headerRef.current, document.querySelector(".sheet"), document.querySelector(".chat-dock")].filter(
      (node): node is HTMLElement => node instanceof HTMLElement,
    );
    for (const node of background) {
      node.inert = true;
    }
    drawerRef.current?.querySelector<HTMLElement>("a")?.focus();

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (headerRef.current !== null) {
          headerRef.current.inert = false;
        }
        setOpenedAt(null);
        menuRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || drawerRef.current === null) {
        return;
      }
      const nodes = [...drawerRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (first === undefined || last === undefined) {
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      for (const node of background) {
        node.inert = false;
      }
    };
  }, [open]);

  function closeToMenu(): void {
    if (headerRef.current !== null) {
      headerRef.current.inert = false;
    }
    setOpenedAt(null);
    menuRef.current?.focus();
  }

  const body = <NavBody unclassified={unclassified} onSelect={mobile ? closeToMenu : undefined} />;

  if (!mobile) {
    return <aside className="sidebar">{body}</aside>;
  }

  return (
    <>
      <header ref={headerRef} className="mobile-bar">
        <button
          ref={menuRef}
          type="button"
          className="nav-menu"
          aria-label="メニューを開く"
          aria-expanded={open}
          aria-controls={open ? "app-nav-drawer" : undefined}
          onClick={() => {
            setOpenedAt(pathname);
          }}
        >
          <span aria-hidden="true">☰</span>
        </button>
        <p className="mobile-title">{screenName(pathname)}</p>
      </header>
      {open ? (
        <>
          <div className="drawer-scrim" onClick={closeToMenu} />
          <aside
            ref={drawerRef}
            id="app-nav-drawer"
            className="sidebar sidebar-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="メニュー"
          >
            {body}
          </aside>
        </>
      ) : null}
    </>
  );
}

function useUnclassifiedCount(pathname: string): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let latest = 0;
    const load = (): void => {
      latest += 1;
      const request = latest;
      void requestJson<unknown[]>("/api/inbox/unclassified").then((result) => {
        if (request === latest && result.success) {
          setCount(result.data.length);
        }
      });
    };
    load();
    const unsubscribe = onDataChanged(load);
    return () => {
      latest += 1;
      unsubscribe();
    };
  }, [pathname]);
  return count;
}

function NavBody(props: { unclassified: number; onSelect?: () => void }) {
  return (
    <>
      <Link to="/" className="wordmark" onClick={props.onSelect}>
        <span className="mark">S</span>
        <span>
          <b>STACK</b>
          <span className="wordmark-sub">Summary</span>
        </span>
      </Link>
      <nav className="nav-links" aria-label="画面">
        <Item screen={IMPORT_SCREEN} primary onSelect={props.onSelect} />
        <NavGroup label="見る">
          {VIEW_SCREENS.map((screen) => (
            <Item key={screen.to} screen={screen} onSelect={props.onSelect} />
          ))}
        </NavGroup>
        <NavGroup label="整理する">
          <Item screen={INBOX_SCREEN} unclassified={props.unclassified} onSelect={props.onSelect} />
        </NavGroup>
        <div className="nav-settings">
          {SETTING_SCREENS.map((screen) => (
            <Item key={screen.to} screen={screen} onSelect={props.onSelect} />
          ))}
        </div>
      </nav>
    </>
  );
}

function NavGroup(props: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="nav-group">
      <p id={id}>{props.label}</p>
      {props.children}
    </div>
  );
}

function Item(props: { screen: NavScreen; primary?: boolean; unclassified?: number; onSelect?: () => void }) {
  const { label, to, icon } = props.screen;
  const count = props.unclassified ?? 0;
  return (
    <NavLink
      to={to}
      end={to === "/"}
      className={props.primary ? "nav-link nav-primary" : "nav-link"}
      aria-label={count > 0 ? `${label} 未分類 ${count} 件` : undefined}
      onClick={props.onSelect}
    >
      <NavIcon name={icon} />
      {label}
      {count > 0 ? <span className="nav-count">{count}</span> : null}
    </NavLink>
  );
}

function NavIcon(props: { name: NavIconName }): ReactNode {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (props.name) {
    case "grid":
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="7" height="7" />
          <rect x="13.5" y="3.5" width="7" height="7" />
          <rect x="3.5" y="13.5" width="7" height="7" />
          <rect x="13.5" y="13.5" width="7" height="7" />
        </svg>
      );
    case "relations":
      return (
        <svg {...common}>
          <circle cx="7" cy="8" r="2.2" />
          <circle cx="17" cy="16" r="2.2" />
          <path d="M9.2 9.4 14.8 14.2" />
        </svg>
      );
    case "import":
      return (
        <svg {...common}>
          <path d="M12 3.5v9" />
          <path d="m8 9.5 4 4 4-4" />
          <path d="M5 16.5h14V20H5z" />
        </svg>
      );
    case "memo":
      return (
        <svg {...common}>
          <path d="M7 3.5h7.2L18 7.2V20.5H7z" />
          <path d="M14 3.7V8h4.2" />
          <path d="M10 12h5" />
          <path d="M10 15.5h5" />
        </svg>
      );
    case "inbox":
      return (
        <svg {...common}>
          <path d="m4 13 2.4-8h11.2L20 13" />
          <path d="M4 13h4.1a3.9 3.9 0 0 0 7.8 0H20v6.5H4z" />
        </svg>
      );
    case "taxonomy":
      return (
        <svg {...common}>
          <path d="M5 6h6v5H5z" />
          <path d="M13 6h6v5h-6z" />
          <path d="M9 14.5h6v5H9z" />
          <path d="M8 11v1.8h8" />
          <path d="M12 12.8v1.7" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <path d="M4 7.5h7M15 7.5h5M4 16.5h4M12 16.5h8" />
          <circle cx="13" cy="7.5" r="2" />
          <circle cx="10" cy="16.5" r="2" />
        </svg>
      );
    case "export":
      return (
        <svg {...common}>
          <path d="M12 14.5V4" />
          <path d="m8 7.5 4-4 4 4" />
          <path d="M5 16.5h14V20H5z" />
        </svg>
      );
    default: {
      const unreachable: never = props.name;
      return unreachable;
    }
  }
}
