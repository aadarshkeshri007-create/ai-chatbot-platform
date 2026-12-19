"use client";

import { usePathname } from "next/navigation";
import { BrandMark } from "@/components/Field";
import ThemeToggle from "@/components/ThemeToggle";
import { WorkspaceIcon } from "@/components/workspace-shell/WorkspaceIcon";
import { getWorkspaceSection } from "@/components/workspace-shell/navigation";
import s from "@/components/workspace-shell/workspace-shell.module.css";

type ChatHeaderProps = {
  onToggleSidebar: () => void;
  sidebarOpen: boolean;
};

export default function ChatHeader({ onToggleSidebar, sidebarOpen }: ChatHeaderProps) {
  const active = getWorkspaceSection(usePathname());
  return (
    <header className={s.toolbar}>
      <div className={s.location}>
        <button id="workspace-navigation-trigger" type="button" onClick={onToggleSidebar} className={s.menu} aria-label="Open workspace navigation"
          aria-expanded={sidebarOpen} aria-controls="workspace-navigation"><WorkspaceIcon name="menu" size={21} /></button>
        <span className={s.locationMark}><BrandMark size={18} /></span>
        <span className={s.locationRoot}>Workspace</span>
        {active && <><span aria-hidden="true" className={s.locationDivider}>/</span><span className={s.locationTitle}>{active.label}</span></>}
      </div>
      <ThemeToggle className={s.theme} />
    </header>
  );
}
