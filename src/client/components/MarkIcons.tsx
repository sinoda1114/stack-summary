export function EyeIcon(props: { label?: string }) {
  return (
    <svg {...iconProps(props.label)} fill="none">
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" fill="currentColor" />
    </svg>
  );
}

export function HeartIcon(props: { label?: string; filled: boolean }) {
  return (
    <svg {...iconProps(props.label)} fill={props.filled ? "currentColor" : "none"}>
      <path d="M12 20.5S3 15 3 8.8A4.8 4.8 0 0 1 12 6.6a4.8 4.8 0 0 1 9 2.2C21 15 12 20.5 12 20.5z" />
    </svg>
  );
}

function iconProps(label: string | undefined) {
  return {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    stroke: "currentColor",
    strokeWidth: 2.2,
    strokeLinejoin: "round" as const,
    ...(label === undefined ? { "aria-hidden": true } : { role: "img", "aria-label": label }),
  };
}
