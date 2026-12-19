"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark } from "@/components/Field";
import { WorkspaceIcon } from "@/components/workspace-shell/WorkspaceIcon";
import { setupLinks, supportLinks } from "@/components/workspace-shell/navigation";
import s from "@/components/workspace-shell/workspace-shell.module.css";

type SidebarProps = {
  conversations: { id: string; title: string }[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  isOpen: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

export default function Sidebar({
  conversations, activeConversationId, onSelectConversation, onNewChat,
  onDeleteConversation, isOpen, onClose, collapsed, onToggleCollapsed,
}: SidebarProps) {
  const pathname = usePathname();
  const sidebar = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    const panel = sidebar.current;
    if (!isOpen || !panel) return;

    const desktop = window.matchMedia("(min-width: 1024px)");
    const trigger = document.getElementById("workspace-navigation-trigger");
    // The drawer becomes visible as it slides in. Focus again on the next
    // frame if the initial focus occurs before the browser paints it.
    closeButton.current?.focus({ preventScroll: true });
    const focusFrame = window.requestAnimationFrame(() => {
      if (!panel.contains(document.activeElement)) closeButton.current?.focus({ preventScroll: true });
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
      if (event.key !== "Tab") return;
      const stops = Array.from(panel.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"))
        .filter((element) => element.getClientRects().length > 0);
      const first = stops[0];
      const last = stops.at(-1);
      if (!panel.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    const onResize = () => { if (desktop.matches) onClose(); };
    desktop.addEventListener("change", onResize);
    document.addEventListener("keydown", onKey);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      desktop.removeEventListener("change", onResize);
      document.removeEventListener("keydown", onKey);
      if (!desktop.matches) trigger?.focus({ preventScroll: true });
    };
  }, [isOpen, onClose]);

  function renderGroup(label: string, links: typeof supportLinks) {
    return (
      <nav aria-label={label} className={s.navGroup}>
        <p className={s.groupLabel} aria-hidden="true">{label}</p>
        {links.map(({ href, label, icon }) => (
          <Link key={href} className={s.navLink} href={href} onClick={onClose}
            aria-current={pathname === href ? "page" : undefined} aria-label={label} title={collapsed ? label : undefined}>
            <WorkspaceIcon name={icon} /><span className={s.railLabel}>{label}</span>
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <>
      <div className={s.overlay} data-open={isOpen} onClick={onClose} aria-hidden="true" />
      <aside id="workspace-navigation" ref={sidebar} className={s.rail} data-open={isOpen} data-collapsed={collapsed}
        role={isOpen ? "dialog" : undefined} aria-modal={isOpen || undefined} aria-label="Workspace navigation">
        <div className={s.railHead}>
          <Link href="/chat" aria-label="SupportAI workspace" className={s.railBrand} onClick={onClose}>
            <span className={s.railMark}><BrandMark size={19} /></span>
            <span className={s.railLabel} aria-hidden={collapsed || undefined}>SupportAI</span>
          </Link>
          <button
            className={s.collapse}
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            aria-controls="workspace-navigation"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <svg
              aria-hidden="true"
              width={18}
              height={18}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path className={s.panelDivider} d="M9 4v16" />
            </svg>
          </button>
          <button ref={closeButton} type="button" className={s.close} onClick={onClose} aria-label="Close workspace navigation">
            <WorkspaceIcon name="close" />
          </button>
        </div>

        <div className={s.railScroll}>
          {pathname === "/chat" ? (
            <button type="button" className={s.newChat} title={collapsed ? "New test chat" : undefined} aria-label="New test chat"
              onClick={() => { setPendingDelete(null); onNewChat(); onClose(); }}>
              <WorkspaceIcon name="plus" /><span className={s.railLabel}>New test chat</span>
            </button>
          ) : (
            <Link href="/chat" className={s.newChat} onClick={onClose} title={collapsed ? "New test chat" : undefined} aria-label="New test chat">
              <WorkspaceIcon name="plus" /><span className={s.railLabel}>New test chat</span>
            </Link>
          )}

          {renderGroup("Support", supportLinks)}
          {renderGroup("Workspace", setupLinks)}

          {pathname === "/chat" && conversations.length > 0 && (
            <nav className={s.recent} aria-label="Recent test chats" aria-hidden={collapsed || undefined}>
              <div className={s.recentInner}>
              <p className={s.groupLabel} aria-hidden="true">Recent test chats</p>
              <ul>
                {conversations.map(({ id, title }) => (
                  <li key={id} className={s.recentRow} data-current={id === activeConversationId}>
                    {pendingDelete === id ? (
                      <>
                        <button type="button" className={s.confirmDelete} onClick={() => { setPendingDelete(null); onDeleteConversation(id); }}>Delete chat</button>
                        <button type="button" className={s.cancelDelete} onClick={() => setPendingDelete(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className={s.recentTitle} title={title} aria-current={id === activeConversationId || undefined}
                          onClick={() => { setPendingDelete(null); onSelectConversation(id); onClose(); }}>{title}</button>
                        <button type="button" className={s.delete} onClick={() => setPendingDelete(id)} aria-label={`Delete ${title}`}><WorkspaceIcon name="trash" size={15} /></button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              </div>
            </nav>
          )}
        </div>
      </aside>
    </>
  );
}
