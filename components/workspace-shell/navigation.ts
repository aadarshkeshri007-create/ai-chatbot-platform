import type { WorkspaceIconName } from "./WorkspaceIcon";

type NavigationItem = { href: string; label: string; icon: WorkspaceIconName };

export const supportLinks: NavigationItem[] = [
  { href: "/overview", label: "Overview", icon: "overview" },
  { href: "/chat", label: "Test chat", icon: "chat" },
  { href: "/handoffs", label: "Support inbox", icon: "inbox" },
  { href: "/history", label: "Conversation history", icon: "history" },
];

export const setupLinks: NavigationItem[] = [
  { href: "/upload", label: "Knowledge base", icon: "docs" },
  { href: "/install", label: "Install widget", icon: "install" },
  { href: "/settings", label: "Settings", icon: "settings" },
  { href: "/profile", label: "Profile", icon: "profile" },
];

export function getWorkspaceSection(path: string) {
  return [...supportLinks, ...setupLinks].find((item) => item.href === path);
}
