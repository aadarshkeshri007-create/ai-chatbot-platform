export type HistoryKind = "ai" | "handoff" | "mixed";

export type HistoryEntry = {
  id: string;
  kind: HistoryKind;
  handoffId?: string;
  title: string;
  customer: string;
  status: string;
  firstActivityAt: string;
  lastActivityAt: string;
  preview: string;
  archived: boolean;
  searchText: string;
};

export type HistoryFilters = {
  search?: string;
  from?: string;
  to?: string;
  status?: string;
  kind?: string;
  archived?: "all" | "active" | "archived";
};

export function isValidUtcDateString(str: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [year, month, day] = str.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function sanitizeHistoryFilters(filters: HistoryFilters): HistoryFilters & { isInvertedDateRange: boolean } {
  const validFrom = filters.from && isValidUtcDateString(filters.from) ? filters.from : "";
  const validTo = filters.to && isValidUtcDateString(filters.to) ? filters.to : "";
  const isInvertedDateRange = Boolean(validFrom && validTo && validFrom > validTo);
  return {
    ...filters,
    from: validFrom,
    to: validTo,
    isInvertedDateRange,
  };
}

export function mergeLinkedHandoffs(
  conversations: HistoryEntry[],
  handoffs: Array<HistoryEntry & { conversationId?: string }>,
): HistoryEntry[] {
  const byConversation = new Map(conversations.map((entry) => [entry.id, entry]));
  const linkedIds = new Set<string>();
  for (const handoff of handoffs) {
    if (!handoff.conversationId) continue;
    const conversation = byConversation.get(handoff.conversationId);
    if (!conversation) continue;
    linkedIds.add(handoff.id);
    conversation.kind = "mixed";
    conversation.handoffId = handoff.id;
    conversation.status = handoff.status;
    conversation.archived = handoff.archived;
    conversation.customer = handoff.customer;
    conversation.lastActivityAt = handoff.lastActivityAt > conversation.lastActivityAt
      ? handoff.lastActivityAt
      : conversation.lastActivityAt;
    conversation.preview = handoff.preview || conversation.preview;
    conversation.searchText += ` ${handoff.searchText}`;
  }
  return [...conversations, ...handoffs.filter((handoff) => !linkedIds.has(handoff.id))]
    .sort((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));
}

export function filterHistoryEntries(
  entries: HistoryEntry[],
  filters: HistoryFilters,
): HistoryEntry[] {
  if (filters.from && filters.to && filters.from > filters.to) return [];
  const query = filters.search?.trim().toLocaleLowerCase() ?? "";
  return entries.filter((entry) => {
    if (query && !entry.searchText.toLocaleLowerCase().includes(query)) return false;
    if (filters.from && entry.lastActivityAt.slice(0, 10) < filters.from) return false;
    if (filters.to && entry.lastActivityAt.slice(0, 10) > filters.to) return false;
    if (filters.status && filters.status !== "all" && entry.status !== filters.status) return false;
    if (filters.kind && filters.kind !== "all" && entry.kind !== filters.kind) return false;
    if (filters.archived === "active" && entry.archived) return false;
    if (filters.archived === "archived" && !entry.archived) return false;
    return true;
  });
}

/**
 * History route pipeline: linked handoffs must be merged before filters are
 * evaluated because they determine a conversation's effective kind, status,
 * archive state, and activity time.
 */
export function mergeAndFilterHistoryEntries(
  conversations: HistoryEntry[],
  handoffs: Array<HistoryEntry & { conversationId?: string }>,
  filters: HistoryFilters,
): HistoryEntry[] {
  return filterHistoryEntries(mergeLinkedHandoffs(conversations, handoffs), filters);
}

export function paginateHistoryEntries<T>(items: T[], page: number, pageSize: number) {
  const safePage = Number.isSafeInteger(page) && page >= 0 ? page : 0;
  const safePageSize = Number.isSafeInteger(pageSize) && pageSize > 0 ? Math.min(pageSize, 100) : 25;
  return {
    items: items.slice(safePage * safePageSize, (safePage + 1) * safePageSize),
    page: safePage,
    pageSize: safePageSize,
    total: items.length,
  };
}
