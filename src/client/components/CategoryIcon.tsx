import type { ReactNode } from "react";

// 大分類の id は、名前や並びを変えても変わらない(migrations/0001、0003、0015)。
const SHAPES: Record<string, ReactNode> = {
  language: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15" />,
  frontend: <path d="M3 5h18v14H3zM3 9.5h18M9 9.5V19" />,
  ui: <path d="M4 4h6.5v6.5H4zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5zM16.75 3.5L20.5 7.25 16.75 11 13 7.25z" />,
  design: <path d="M4 20l1.2-4.8L16.5 3.9a2 2 0 0 1 2.9 0l.7.7a2 2 0 0 1 0 2.9L8.8 18.8zM14 6.5l3.5 3.5M13 20h7" />,
  "app-build": <path d="M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5" />,
  backend: <path d="M4 4h16v6.5H4zM4 13.5h16V20H4zM7.5 7.25h.1M7.5 16.75h.1" />,
  database: (
    <>
      <ellipse cx="12" cy="5.5" rx="8" ry="2.8" />
      <path d="M4 5.5v13c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8v-13M4 12c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8" />
    </>
  ),
  infra: <path d="M7 19h10.5a4 4 0 0 0 .6-7.95A6.2 6.2 0 0 0 6.2 10 4.5 4.5 0 0 0 7 19z" />,
  devops: <path d="M2.5 12.5h4l3-8 5 15 3-7h4" />,
  security: <path d="M12 3l8 3v6c0 4.6-3.4 7.8-8 9-4.6-1.2-8-4.4-8-9V6zM8.5 12l2.5 2.5 4.5-5" />,
  "dev-tools": <path d="M20.5 7.5a5.5 5.5 0 0 1-7.4 5.1L6.2 19.5a2.1 2.1 0 0 1-3-3l6.9-6.9a5.5 5.5 0 0 1 6.7-6.9l-3.2 3.2 2.5 2.5 3.2-3.2c.5.7 1.2 1.6 1.2 2.3z" />,
  "ai-dev-tools": <path d="M3 4.5h18v15H3zM7 9l3 3-3 3M13 15h4" />,
  "ai-app": <path d="M4 4.5h16v11.5h-9L6.5 20v-4H4zM8.5 10.25h.1M12 10.25h.1M15.5 10.25h.1" />,
  "ai-model": <path d="M11 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 16v5M16.5 18.5h5" />,
  app: <path d="M7 2.5h10v19H7zM11 18.5h2" />,
  reference: <path d="M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14" />,
};

const OTHER = <path d="M3 6h6l2 2.5h10V19H3z" />;

/** 全体図の大分類の見出しに付ける。名前が横に出るので、読み上げには出さない。 */
export function CategoryIcon(props: { categoryId: string | null }) {
  return (
    <svg
      className="shelf-icon"
      width={22}
      height={22}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {SHAPES[props.categoryId ?? ""] ?? OTHER}
    </svg>
  );
}
