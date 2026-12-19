import type { ReactNode } from "react";

const paths = {
  overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
  chat: <path d="M6 18H4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-3 2Z" />,
  inbox: <><path d="M5 5h14l3 8v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5l3-8Z" /><path d="M2 13h6l2 3h4l2-3h6" /></>,
  history: <><path d="M3 12a9 9 0 1 1 2.7 6.4M3 5v7h7" /><path d="M12 7v5l3 2" /></>,
  docs: <><path d="M6 3h8l4 4v14H6zM14 3v5h4" /><path d="M9 12h6m-6 4h6" /></>,
  install: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18m-11 3-3 2 3 2m4-4 3 2-3 2" /></>,
  settings: <><path d="M4 7h5m4 0h7M4 17h10m4 0h2" /><circle cx="11" cy="7" r="2" /><circle cx="16" cy="17" r="2" /></>,
  profile: <><circle cx="12" cy="8" r="3.2" /><path d="M5 20v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1" /></>,
  panel: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  trash: <><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7" /><path d="M10 11v5m4-5v5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
} satisfies Record<string, ReactNode>;

export type WorkspaceIconName = keyof typeof paths;

export function WorkspaceIcon({ name, size = 18 }: { name: WorkspaceIconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
