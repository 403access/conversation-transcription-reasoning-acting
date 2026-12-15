import type { ReactNode } from "react";

export type IconName =
  | "mic"
  | "stop"
  | "sparkles"
  | "download"
  | "settings"
  | "trash"
  | "plus"
  | "back"
  | "external"
  | "book"
  | "github"
  | "note"
  | "task"
  | "check"
  | "alert"
  | "wave"
  | "flow"
  | "range"
  | "volume"
  | "volumeOff"
  | "play"
  | "layers"
  | "chip"
  | "cpu"
  | "memory"
  | "disk"
  | "gpu"
  | "close"
  | "chevron"
  | "sort"
  | "sortAsc"
  | "sortDesc"
  | "filter"
  | "globe"
  | "bolt"
  | "gauge"
  | "search"
  | "info"
  | "edit"
  | "save";

const paths: Record<IconName, ReactNode> = {
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  sparkles: (
    <>
      <path d="M12 3l1.8 4.6L18.4 9.4 13.8 11.2 12 15.8 10.2 11.2 5.6 9.4 10.2 7.6z" />
      <path d="M18 14l.9 2.2 2.1.8-2.1.8L18 20l-.9-2.2-2.1-.8 2.1-.8z" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v11" />
      <path d="M7 10l5 5 5-5" />
      <path d="M4 19h16" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16" />
      <path d="M10 11v6M14 11v6" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M9 7V4h6v3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  back: (
    <>
      <path d="M19 12H5" />
      <path d="M12 19l-7-7 7-7" />
    </>
  ),
  external: (
    <>
      <path d="M14 4h6v6" />
      <path d="M20 4L10 14" />
      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </>
  ),
  book: (
    <>
      <path d="M4 5a2 2 0 0 1 2-2h5v18H6a2 2 0 0 1-2-2z" />
      <path d="M20 5a2 2 0 0 0-2-2h-5v18h5a2 2 0 0 0 2-2z" />
    </>
  ),
  github: (
    <path d="M9 19c-4 1.4-4-2.2-6-2.7m12 5.7v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6.2a4.8 4.8 0 0 0-1.3-3.4 4.4 4.4 0 0 0-.1-3.3s-1.1-.3-3.5 1.3a12 12 0 0 0-6.4 0C6.3 3.3 5.2 3.6 5.2 3.6a4.4 4.4 0 0 0-.1 3.3A4.8 4.8 0 0 0 3.8 10c0 4.8 2.7 5.9 5.5 6.2-.6.6-.6 1.2-.5 2V22" />
  ),
  note: (
    <>
      <path d="M5 4h9l5 5v11H5z" />
      <path d="M14 4v5h5" />
      <path d="M8 13h8M8 17h5" />
    </>
  ),
  task: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 12l3 3 5-6" />
    </>
  ),
  check: <path d="M4 12l5 5L20 6" />,
  alert: (
    <>
      <path d="M12 3l9 17H3z" />
      <path d="M12 9v5M12 17h.01" />
    </>
  ),
  wave: (
    <>
      <path d="M3 12h2l2-5 3 10 3-7 2 4h6" />
    </>
  ),
  flow: (
    <>
      <circle cx="6" cy="6" r="2" />
      <circle cx="18" cy="12" r="2" />
      <circle cx="6" cy="18" r="2" />
      <path d="M7.8 7.1L16.2 11M7.8 16.9L16.2 13" />
    </>
  ),
  range: (
    <>
      <path d="M8 3H4v18h4" />
      <path d="M16 3h4v18h-4" />
      <path d="M9 12h6" />
    </>
  ),
  volume: (
    <>
      <path d="M11 5L6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 5.5a9 9 0 0 1 0 13" />
    </>
  ),
  volumeOff: (
    <>
      <path d="M11 5L6 9H3v6h3l5 4z" />
      <path d="M16 9l6 6M22 9l-6 6" />
    </>
  ),
  play: <path d="M8 5l11 7-11 7z" />,
  layers: (
    <>
      <path d="M12 3l9 5-9 5-9-5z" />
      <path d="M3 12l9 5 9-5" />
      <path d="M3 16l9 5 9-5" />
    </>
  ),
  chip: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
    </>
  ),
  cpu: (
    <>
      <rect x="5" y="5" width="14" height="14" rx="2.5" />
      <rect x="9" y="9" width="6" height="6" rx="1.5" />
      <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
    </>
  ),
  memory: (
    <>
      <rect x="2" y="7" width="20" height="9" rx="1.5" />
      <path d="M6 16v3M9 16v3M12 16v3M15 16v3M18 16v3" />
      <path d="M6 11h3M15 11h3" />
    </>
  ),
  disk: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="12" cy="11.5" r="3.5" />
      <path d="M14.5 14l2.5 2.5" />
      <path d="M7 17h.01" />
    </>
  ),
  gpu: (
    <>
      <rect x="2" y="6" width="20" height="11" rx="2" />
      <circle cx="9.5" cy="11.5" r="3" />
      <path d="M9.5 8.5v6M6.5 11.5h6" />
      <path d="M15.5 9v5M18 9v5" />
      <path d="M5 20h9" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  sort: (
    <>
      <path d="M8 4v16M5 7l3-3 3 3" />
      <path d="M16 20V4M13 17l3 3 3-3" />
    </>
  ),
  sortAsc: (
    <>
      <path d="M7 20V4M3 8l4-4 4 4" />
      <path d="M13 6h8M13 12h6M13 18h4" />
    </>
  ),
  sortDesc: (
    <>
      <path d="M7 4v16M3 16l4 4 4-4" />
      <path d="M13 6h8M13 12h6M13 18h4" />
    </>
  ),
  filter: <path d="M3 5h18l-7 8v6l-4 2v-8z" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.5 2.6 4 5.7 4 9s-1.5 6.4-4 9c-2.5-2.6-4-5.7-4-9s1.5-6.4 4-9z" />
    </>
  ),
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  gauge: (
    <>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="M12 17l4.5-5.5" />
      <circle cx="12" cy="17" r="1.3" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  save: (
    <>
      <path d="M5 3h11l3 3v15H5z" />
      <path d="M8 3v6h8V3" />
      <path d="M8 13h8v6H8z" />
    </>
  ),
};

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
