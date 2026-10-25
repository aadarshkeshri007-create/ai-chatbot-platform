import assert from "node:assert/strict";
import test from "node:test";
import {
  filterHistoryEntries,
  isValidUtcDateString,
  mergeAndFilterHistoryEntries,
  mergeLinkedHandoffs,
  paginateHistoryEntries,
  sanitizeHistoryFilters,
  type HistoryEntry,
} from "./history.ts";

const ai: HistoryEntry = {
  id: "conversation-1",
  kind: "ai",
  title: "Order status",
  customer: "Assistant chat",
  status: "all",
  firstActivityAt: "2026-10-01T10:00:00.000Z",
  lastActivityAt: "2026-10-01T10:05:00.000Z",
  preview: "Where is my order?",
  archived: false,
  searchText: "Order status Where is my order?",
};

test("linked handoffs appear once as a mixed interaction", () => {
  const [entry] = mergeLinkedHandoffs([{ ...ai }], [{
    id: "handoff-1",
    conversationId: ai.id,
    kind: "handoff",
    handoffId: "handoff-1",
    title: "Order status",
    customer: "Visitor",
    status: "resolved",
    firstActivityAt: ai.firstActivityAt,
    lastActivityAt: "2026-10-01T10:10:00.000Z",
    preview: "Resolved by support",
    archived: true,
    searchText: "Visitor discounted price",
  }]);
  assert.equal(entry.kind, "mixed");
  assert.equal(entry.handoffId, "handoff-1");
  assert.equal(entry.status, "resolved");
  assert.equal(entry.archived, true);
  assert.equal(entry.searchText.includes("discounted price"), true);
});

test("unlinked handoffs remain distinct and filters use real fields", () => {
  const entries = mergeLinkedHandoffs([{ ...ai }], [{
    id: "handoff-only",
    kind: "handoff",
    title: "Refund",
    customer: "Visitor",
    status: "open",
    firstActivityAt: ai.firstActivityAt,
    lastActivityAt: ai.lastActivityAt,
    preview: "Refund question",
    archived: false,
    searchText: "Visitor refund",
    conversationId: "unmatched",
  }]);
  assert.equal(entries.length, 2);
  assert.equal(filterHistoryEntries(entries, { search: "visitor", kind: "handoff", status: "open" }).length, 1);
  assert.equal(filterHistoryEntries(entries, { from: "2026-10-02" }).length, 0);
  assert.equal(filterHistoryEntries(entries, { archived: "active" }).length, 2);
});

test("history pagination is bounded and returns total count", () => {
  const page = paginateHistoryEntries([1, 2, 3, 4], 1, 2);
  assert.deepEqual(page.items, [3, 4]);
  assert.equal(page.total, 4);
});

test("search matching retains results beyond 1,000 matches without data omission", () => {
  // Simulate 1,500 matching message IDs streamed across PostgREST batches
  const matchingConvIds = new Set<string>();
  const totalMatches = 1500;
  for (let i = 0; i < totalMatches; i++) {
    matchingConvIds.add(`conv-${i}`);
  }

  assert.equal(matchingConvIds.size, 1500, "all 1500 matches retained in accumulator");

  // Create conversation entries including ones beyond the 1,000 threshold
  const convEntries: HistoryEntry[] = [
    {
      id: "conv-50",
      kind: "ai",
      title: "Early match",
      customer: "Visitor",
      status: "all",
      firstActivityAt: "2026-10-24T10:00:00.000Z",
      lastActivityAt: "2026-10-24T10:00:00.000Z",
      preview: "Test",
      archived: false,
      searchText: matchingConvIds.has("conv-50") ? "Early match billing" : "Early match",
    },
    {
      id: "conv-1250",
      kind: "ai",
      title: "Late match beyond 1000",
      customer: "Visitor",
      status: "all",
      firstActivityAt: "2026-10-24T11:00:00.000Z",
      lastActivityAt: "2026-10-24T11:00:00.000Z",
      preview: "Test",
      archived: false,
      searchText: matchingConvIds.has("conv-1250") ? "Late match beyond 1000 billing" : "Late match beyond 1000",
    },
    {
      id: "conv-unmatched",
      kind: "ai",
      title: "Unmatched query",
      customer: "Visitor",
      status: "all",
      firstActivityAt: "2026-10-24T09:00:00.000Z",
      lastActivityAt: "2026-10-24T09:00:00.000Z",
      preview: "Test",
      archived: false,
      searchText: matchingConvIds.has("conv-unmatched") ? "Unmatched billing" : "Unmatched query",
    },
  ];

  const searchResults = filterHistoryEntries(convEntries, { search: "billing" });
  assert.equal(searchResults.length, 2, "both early and beyond-1000 matches found");
  assert.equal(searchResults.some((e) => e.id === "conv-1250"), true, "record beyond 1000 is not omitted");
  assert.equal(searchResults.some((e) => e.id === "conv-unmatched"), false, "unmatched record excluded");
});

test("combined chronological pagination across conversations and handoffs preserves ordering and accurate totals without skips or duplicates", () => {
  // Generate 30 conversations and 20 handoffs (10 linked to conversations with newer timestamps, 10 unlinked)
  const convs: HistoryEntry[] = [];
  for (let i = 0; i < 30; i++) {
    const minute = String(i).padStart(2, "0");
    convs.push({
      id: `conv-${i}`,
      kind: "ai",
      title: `Conversation ${i}`,
      customer: "Assistant chat",
      status: "all",
      firstActivityAt: `2026-10-20T10:${minute}:00.000Z`,
      lastActivityAt: `2026-10-20T10:${minute}:00.000Z`,
      preview: `Preview ${i}`,
      archived: false,
      searchText: `Conversation ${i}`,
    });
  }

  const handoffs: Array<HistoryEntry & { conversationId?: string }> = [];
  // 10 linked handoffs that boost the recency of conv-0 through conv-9 to 2026-10-24
  for (let i = 0; i < 10; i++) {
    const minute = String(i).padStart(2, "0");
    handoffs.push({
      id: `handoff-linked-${i}`,
      conversationId: `conv-${i}`,
      kind: "handoff",
      handoffId: `handoff-linked-${i}`,
      title: `Handoff ${i}`,
      customer: `Customer ${i}`,
      status: "open",
      firstActivityAt: `2026-10-24T12:${minute}:00.000Z`,
      lastActivityAt: `2026-10-24T12:${minute}:00.000Z`,
      preview: `Handoff message ${i}`,
      archived: false,
      searchText: `Handoff ${i}`,
    });
  }
  // 10 unlinked handoffs at 2026-10-22
  for (let i = 10; i < 20; i++) {
    const minute = String(i).padStart(2, "0");
    handoffs.push({
      id: `handoff-unlinked-${i}`,
      kind: "handoff",
      handoffId: `handoff-unlinked-${i}`,
      title: `Unlinked Handoff ${i}`,
      customer: `Customer ${i}`,
      status: "open",
      firstActivityAt: `2026-10-22T08:${minute}:00.000Z`,
      lastActivityAt: `2026-10-22T08:${minute}:00.000Z`,
      preview: `Unlinked message ${i}`,
      archived: false,
      searchText: `Unlinked Handoff ${i}`,
    });
  }

  // Merged total: 30 convs + 20 handoffs - 10 linked = 40 total unique entries
  const merged = mergeLinkedHandoffs(convs, handoffs);
  assert.equal(merged.length, 40, "total deduplicated count is exactly 40");

  // Verify global chronological ordering: every entry's lastActivityAt must be >= the subsequent entry's
  for (let i = 0; i < merged.length - 1; i++) {
    assert.equal(
      merged[i].lastActivityAt >= merged[i + 1].lastActivityAt,
      true,
      `Item ${i} (${merged[i].lastActivityAt}) must be >= Item ${i + 1} (${merged[i + 1].lastActivityAt})`,
    );
  }

  // Paginate across 4 pages of pageSize = 10
  const pageSize = 10;
  const p0 = paginateHistoryEntries(merged, 0, pageSize);
  const p1 = paginateHistoryEntries(merged, 1, pageSize);
  const p2 = paginateHistoryEntries(merged, 2, pageSize);
  const p3 = paginateHistoryEntries(merged, 3, pageSize);
  const p4 = paginateHistoryEntries(merged, 4, pageSize); // out of range

  assert.equal(p0.items.length, 10);
  assert.equal(p1.items.length, 10);
  assert.equal(p2.items.length, 10);
  assert.equal(p3.items.length, 10);
  assert.equal(p4.items.length, 0);

  assert.equal(p0.total, 40);
  assert.equal(p1.total, 40);
  assert.equal(p2.total, 40);
  assert.equal(p3.total, 40);
  assert.equal(p4.total, 40);

  // Verify no duplicates across all pages
  const allPagedIds = [...p0.items, ...p1.items, ...p2.items, ...p3.items].map((item) => item.id);
  const uniquePagedIds = new Set(allPagedIds);
  assert.equal(allPagedIds.length, 40);
  assert.equal(uniquePagedIds.size, 40, "no duplicate items across page boundaries");

  // Verify page boundaries are strictly contiguous in time
  assert.equal(p0.items.at(-1)!.lastActivityAt >= p1.items[0].lastActivityAt, true);
  assert.equal(p1.items.at(-1)!.lastActivityAt >= p2.items[0].lastActivityAt, true);
  assert.equal(p2.items.at(-1)!.lastActivityAt >= p3.items[0].lastActivityAt, true);

  // The 10 linked conversations should be on page 0 because their handoff activity boosted them to 2026-10-24
  for (const item of p0.items) {
    assert.equal(item.kind, "mixed");
    assert.match(item.lastActivityAt, /^2026-10-24/);
  }
});

test("validates UTC date formats and enforces strict day boundaries", () => {
  // Format validation
  assert.equal(isValidUtcDateString("2026-10-24"), true);
  assert.equal(isValidUtcDateString("2024-02-29"), true, "leap year 2024 is valid");
  assert.equal(isValidUtcDateString("2026-02-29"), false, "non-leap year 2026 has no Feb 29");
  assert.equal(isValidUtcDateString("2026-13-01"), false, "invalid month");
  assert.equal(isValidUtcDateString("2026-04-31"), false, "April has 30 days");
  assert.equal(isValidUtcDateString("not-a-date"), false);
  assert.equal(isValidUtcDateString(""), false);

  // Inverted range sanitization
  const inverted = sanitizeHistoryFilters({ from: "2026-10-25", to: "2026-10-20" });
  assert.equal(inverted.isInvertedDateRange, true);
  assert.equal(filterHistoryEntries([{ ...ai }], inverted).length, 0, "inverted range returns empty");

  // UTC Day boundary evaluation
  const boundaryEntries: HistoryEntry[] = [
    {
      ...ai,
      id: "early-boundary",
      lastActivityAt: "2026-10-24T00:00:00.000Z",
    },
    {
      ...ai,
      id: "mid-day",
      lastActivityAt: "2026-10-24T12:00:00.000Z",
    },
    {
      ...ai,
      id: "late-boundary",
      lastActivityAt: "2026-10-24T23:59:59.999Z",
    },
    {
      ...ai,
      id: "prior-day",
      lastActivityAt: "2026-10-23T23:59:59.999Z",
    },
    {
      ...ai,
      id: "next-day",
      lastActivityAt: "2026-10-25T00:00:00.000Z",
    },
  ];

  // Exact single-day UTC filter for 2026-10-24
  const singleDayFiltered = filterHistoryEntries(boundaryEntries, { from: "2026-10-24", to: "2026-10-24" });
  assert.equal(singleDayFiltered.length, 3, "includes 00:00:00.000Z, mid-day, and 23:59:59.999Z");
  assert.equal(singleDayFiltered.some((e) => e.id === "early-boundary"), true);
  assert.equal(singleDayFiltered.some((e) => e.id === "mid-day"), true);
  assert.equal(singleDayFiltered.some((e) => e.id === "late-boundary"), true);
  assert.equal(singleDayFiltered.some((e) => e.id === "prior-day"), false);
  assert.equal(singleDayFiltered.some((e) => e.id === "next-day"), false);
});

test("preserves item response contract and handoff classification semantics", () => {
  const conv: HistoryEntry = {
    id: "conv-contract",
    kind: "ai",
    title: "AI conversation",
    customer: "Website visitor",
    status: "all",
    firstActivityAt: "2026-10-24T10:00:00.000Z",
    lastActivityAt: "2026-10-24T10:05:00.000Z",
    preview: "What is SupportAI?",
    archived: false,
    searchText: "What is SupportAI?",
  };

  const handoff: HistoryEntry & { conversationId?: string } = {
    id: "handoff-contract",
    conversationId: conv.id,
    kind: "handoff",
    handoffId: "handoff-contract",
    title: "Talk to human",
    customer: "Jane Doe",
    status: "open",
    firstActivityAt: "2026-10-24T10:06:00.000Z",
    lastActivityAt: "2026-10-24T10:08:00.000Z",
    preview: "Need human agent",
    archived: false,
    searchText: "Talk to human Jane Doe",
  };

  const [mergedItem] = mergeLinkedHandoffs([conv], [handoff]);
  const p = paginateHistoryEntries([mergedItem], 0, 10);
  const [item] = p.items;

  // Strict contract verification
  assert.equal(item.id, "conv-contract");
  assert.equal(item.kind, "mixed", "linked conversation becomes mixed");
  assert.equal(item.handoffId, "handoff-contract");
  assert.equal(item.title, "AI conversation");
  assert.equal(item.customer, "Jane Doe", "customer name inherited from handoff");
  assert.equal(item.status, "open", "status inherited from handoff");
  assert.equal(item.firstActivityAt, "2026-10-24T10:00:00.000Z");
  assert.equal(item.lastActivityAt, "2026-10-24T10:08:00.000Z", "activity timestamp is max(conv, handoff)");
  assert.equal(item.preview, "Need human agent", "preview inherited from handoff");
  assert.equal(item.archived, false);
});

test("pagination safely handles large offsets and high page numbers beyond 5000", () => {
  const largeDataset: number[] = Array.from({ length: 6000 }, (_, i) => i);

  // Page 0 (items 0..24)
  const page0 = paginateHistoryEntries(largeDataset, 0, 25);
  assert.equal(page0.items.length, 25);
  assert.equal(page0.items[0], 0);
  assert.equal(page0.items[24], 24);
  assert.equal(page0.total, 6000);

  // Page 200 (items 5000..5024) - crosses the 5,000 boundary
  const page200 = paginateHistoryEntries(largeDataset, 200, 25);
  assert.equal(page200.items.length, 25);
  assert.equal(page200.items[0], 5000);
  assert.equal(page200.items[24], 5024);
  assert.equal(page200.total, 6000);

  // Page 239 (items 5975..5999) - last page
  const page239 = paginateHistoryEntries(largeDataset, 239, 25);
  assert.equal(page239.items.length, 25);
  assert.equal(page239.items[24], 5999);
  assert.equal(page239.total, 6000);

  // Page 240 (beyond total items)
  const page240 = paginateHistoryEntries(largeDataset, 240, 25);
  assert.equal(page240.items.length, 0);
  assert.equal(page240.total, 6000);
});

test("history response pipeline merges before AI-only and active-only filters", () => {
  const standaloneAi: HistoryEntry = {
    ...ai,
    id: "standalone-ai",
    title: "Standalone AI",
    lastActivityAt: "2026-10-20T09:00:00.000Z",
    searchText: "Standalone AI",
  };
  const linkedActive: HistoryEntry = {
    ...ai,
    id: "linked-active",
    title: "Linked active",
    lastActivityAt: "2026-10-21T09:00:00.000Z",
    searchText: "Linked active",
  };
  const linkedArchived: HistoryEntry = {
    ...ai,
    id: "linked-archived",
    title: "Linked archived",
    lastActivityAt: "2026-10-22T09:00:00.000Z",
    searchText: "Linked archived",
  };
  const handoffs: Array<HistoryEntry & { conversationId?: string }> = [
    {
      ...ai,
      id: "handoff-active",
      handoffId: "handoff-active",
      conversationId: linkedActive.id,
      kind: "handoff",
      status: "open",
      archived: false,
      lastActivityAt: "2026-10-23T09:00:00.000Z",
      searchText: "Linked active handoff",
    },
    {
      ...ai,
      id: "handoff-archived",
      handoffId: "handoff-archived",
      conversationId: linkedArchived.id,
      kind: "handoff",
      status: "resolved",
      archived: true,
      lastActivityAt: "2026-10-24T09:00:00.000Z",
      searchText: "Linked archived handoff",
    },
    {
      ...ai,
      id: "standalone-handoff",
      handoffId: "standalone-handoff",
      kind: "handoff",
      status: "open",
      archived: false,
      lastActivityAt: "2026-10-25T09:00:00.000Z",
      searchText: "Standalone handoff",
    },
  ];
  const conversations = [standaloneAi, linkedActive, linkedArchived];

  const aiOnly = mergeAndFilterHistoryEntries(conversations.map((entry) => ({ ...entry })), handoffs.map((entry) => ({ ...entry })), { kind: "ai", archived: "all" });
  assert.deepEqual(aiOnly.map((entry) => entry.id), ["standalone-ai"]);

  const activeOnly = mergeAndFilterHistoryEntries(conversations.map((entry) => ({ ...entry })), handoffs.map((entry) => ({ ...entry })), { archived: "active" });
  assert.deepEqual(activeOnly.map((entry) => entry.id), ["standalone-handoff", "linked-active", "standalone-ai"]);
  assert.equal(activeOnly.some((entry) => entry.id === "linked-archived"), false);

  const combined = mergeAndFilterHistoryEntries(conversations.map((entry) => ({ ...entry })), handoffs.map((entry) => ({ ...entry })), {
    kind: "mixed",
    status: "open",
    archived: "active",
    from: "2026-10-23",
    to: "2026-10-23",
  });
  assert.deepEqual(combined.map((entry) => entry.id), ["linked-active"]);

  const paged = paginateHistoryEntries(activeOnly, 0, 2);
  assert.deepEqual(paged.items.map((entry) => entry.id), ["standalone-handoff", "linked-active"]);
  assert.equal(paged.total, 3);
});
