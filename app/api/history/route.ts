import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  mergeAndFilterHistoryEntries,
  paginateHistoryEntries,
  sanitizeHistoryFilters,
  type HistoryEntry,
  type HistoryFilters,
} from "@/lib/history";

type ConversationRow = { id: string; title: string | null; updated_at: string; assistant_id: string | null };
type MessageRow = { conversation_id: string; role: string; content: string; created_at: string; sources: unknown };
type HandoffRow = {
  id: string;
  conversation_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  reason: string;
  latest_message: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};
type HandoffTranscriptRow = { id: string; transcript: unknown };
type HandoffMessageRow = { id: string; handoff_id: string; role: string; content: string; created_at: string };

const snippet = (value: string, length = 180) => value.replace(/\s+/g, " ").trim().slice(0, length);

/**
 * Paged accumulator that streams matching IDs across PostgREST batches without
 * imposing an arbitrary .limit(1000) ceiling or loading message bodies into memory.
 */
async function fetchAllMatchingIds(
  fetchBatch: (from: number, to: number) => PromiseLike<{ data: Array<Record<string, unknown>> | null; error: unknown }>,
  key: string,
  maxIds = 25000,
): Promise<{ ids: Set<string> | null; error: unknown }> {
  const ids = new Set<string>();
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await fetchBatch(offset, offset + pageSize - 1);
    if (error) return { ids: null, error };
    const page = data ?? [];
    for (const row of page) {
      const val = row[key];
      if (typeof val === "string" && val) ids.add(val);
    }
    if (page.length < pageSize || ids.size >= maxIds) break;
  }
  return { ids, error: null };
}

/**
 * Paged row fetcher with bounded safety limit to prevent unbounded memory usage.
 * Returns truncated: true if results hit the safety ceiling so truncation is explicit.
 */
async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  maxRows = 5000,
) {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const { data, error } = await fetchPage(offset, offset + pageSize - 1);
    if (error) return { data: null, error, truncated: false };
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return { data: rows, error: null, truncated: false };
  }
  return { data: rows, error: null, truncated: true };
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const rawPage = Number(searchParams.get("page") ?? 0);
  const rawPageSize = Number(searchParams.get("pageSize") ?? 25);
  const page = Number.isSafeInteger(rawPage) && rawPage >= 0 ? rawPage : 0;
  const pageSize = Number.isSafeInteger(rawPageSize) && rawPageSize > 0 ? Math.min(rawPageSize, 100) : 25;
  const archived = searchParams.get("archived");

  const rawFilters: HistoryFilters = {
    search: searchParams.get("search") ?? "",
    from: searchParams.get("from") ?? "",
    to: searchParams.get("to") ?? "",
    status: searchParams.get("status") ?? "all",
    kind: searchParams.get("kind") ?? "all",
    archived: archived === "archived" || archived === "all" ? archived : "active",
  };
  const sanitized = sanitizeHistoryFilters(rawFilters);

  if (sanitized.isInvertedDateRange) {
    return NextResponse.json({
      items: [],
      page,
      pageSize,
      total: 0,
    });
  }
  const filters: HistoryFilters = sanitized;

  const { data: ownerProfile } = await supabase.from("profiles").select("assistant_id").eq("id", user.id).maybeSingle();

  // Dynamically scale candidate window to accommodate requested page while bounding memory (5000 min, 10000 max)
  const requiredRows = (page + 1) * pageSize;
  const maxCandidateRows = Math.min(10000, Math.max(5000, requiredRows + pageSize * 5));
  let isCandidatePoolTruncated = false;

  // If search filter is specified, stream matching conversation/handoff IDs without an arbitrary 1000 limit
  let matchedMessageConvIds: Set<string> | null = null;
  let matchedHandoffMsgIds: Set<string> | null = null;
  const searchQuery = filters.search?.trim();

  if (searchQuery) {
    const [msgResult, handoffMsgResult] = await Promise.all([
      fetchAllMatchingIds(
        (from, to) => supabase.from("messages").select("conversation_id").ilike("content", `%${searchQuery}%`).range(from, to),
        "conversation_id",
      ),
      fetchAllMatchingIds(
        (from, to) => supabase.from("handoff_messages").select("handoff_id").ilike("content", `%${searchQuery}%`).range(from, to),
        "handoff_id",
      ),
    ]);
    if (msgResult.error || handoffMsgResult.error) {
      console.error("[history] search-failed");
      return NextResponse.json({ error: "Unable to load conversation history." }, { status: 500 });
    }
    matchedMessageConvIds = msgResult.ids;
    matchedHandoffMsgIds = handoffMsgResult.ids;
  }

  const fetchHandoffs = async (fromOffset: number, toOffset: number) => {
    const query = supabase.from("handoff_requests")
      .select("id, conversation_id, customer_name, customer_email, reason, latest_message, status, created_at, updated_at, archived_at")
      .eq("owner_user_id", user.id);
    return query.order("updated_at", { ascending: false }).range(fromOffset, toOffset);
  };

  const fetchConversations = async (fromOffset: number, toOffset: number, isVisitor: boolean) => {
    let query = supabase.from("conversations")
      .select("id, title, updated_at, assistant_id")
      .eq("is_test", false);

    if (isVisitor) {
      if (!ownerProfile?.assistant_id) return { data: [] as ConversationRow[], error: null };
      query = query.eq("assistant_id", ownerProfile.assistant_id).is("user_id", null);
    } else {
      query = query.eq("user_id", user.id);
    }

    return query.order("updated_at", { ascending: false }).range(fromOffset, toOffset);
  };

  const [handoffResult, ownedResult, visitorResult] = await Promise.all([
    fetchAllPages<HandoffRow>((from, to) => fetchHandoffs(from, to), maxCandidateRows),
    fetchAllPages<ConversationRow>((from, to) => fetchConversations(from, to, false), maxCandidateRows),
    ownerProfile?.assistant_id
      ? fetchAllPages<ConversationRow>((from, to) => fetchConversations(from, to, true), maxCandidateRows)
      : Promise.resolve({ data: [] as ConversationRow[], error: null, truncated: false }),
  ]);
  if (handoffResult.error || ownedResult.error || visitorResult.error) {
    console.error("[history] candidate-list-failed");
    return NextResponse.json({ error: "Unable to load conversation history." }, { status: 500 });
  }
  if (handoffResult.truncated || ownedResult.truncated || visitorResult.truncated) isCandidatePoolTruncated = true;
  const handoffs = handoffResult.data ?? [];
  const conversations = [...(ownedResult.data ?? []), ...(visitorResult.data ?? [])];

  // Construct initial lightweight HistoryEntry candidates without fetching all message contents
  const conversationEntries: HistoryEntry[] = conversations.map((conversation) => {
    const title = conversation.title?.trim() || "AI conversation";
    const preview = "";
    const matchesMessageSearch = matchedMessageConvIds ? matchedMessageConvIds.has(conversation.id) : false;
    const matchesTitleSearch = searchQuery ? title.toLowerCase().includes(searchQuery.toLowerCase()) : false;
    const searchText = matchesMessageSearch || matchesTitleSearch
      ? `${title} ${searchQuery}`
      : title;

    return {
      id: conversation.id,
      kind: "ai",
      title,
      customer: conversation.assistant_id ? "Website visitor" : "Assistant chat",
      status: "all",
      firstActivityAt: conversation.updated_at,
      lastActivityAt: conversation.updated_at,
      preview,
      archived: false,
      searchText,
    };
  });

  const handoffEntries = handoffs.map((handoff) => {
    const title = snippet(handoff.latest_message || handoff.reason, 80);
    const preview = snippet(handoff.latest_message || title);
    const matchesHandoffMsgSearch = matchedHandoffMsgIds ? matchedHandoffMsgIds.has(handoff.id) : false;
    const matchesFieldSearch = searchQuery
      ? [handoff.customer_name, handoff.customer_email, handoff.reason, handoff.latest_message].some(
        (f) => f && f.toLowerCase().includes(searchQuery.toLowerCase()),
      )
      : false;
    const searchText = matchesHandoffMsgSearch || matchesFieldSearch
      ? `${title} ${preview} ${handoff.customer_name ?? ""} ${handoff.customer_email ?? ""} ${handoff.reason} ${searchQuery}`
      : `${title} ${preview} ${handoff.customer_name ?? ""} ${handoff.customer_email ?? ""} ${handoff.reason}`;

    const entry: HistoryEntry & { conversationId?: string } = {
      id: handoff.id,
      kind: "handoff",
      handoffId: handoff.id,
      title,
      customer: handoff.customer_name || handoff.customer_email || "Website visitor",
      status: handoff.status,
      firstActivityAt: handoff.created_at,
      lastActivityAt: handoff.updated_at,
      preview,
      archived: Boolean(handoff.archived_at),
      searchText,
      conversationId: handoff.conversation_id ?? undefined,
    };
    return entry;
  });

  // Filters apply only after every linked handoff has contributed its final
  // kind, status, and archive state to the conversation it belongs to.
  const filtered = mergeAndFilterHistoryEntries(conversationEntries, handoffEntries, filters);
  const result = paginateHistoryEntries(filtered, page, pageSize);

  // If the requested page is empty, return immediately without querying messages or transcripts
  if (result.items.length === 0) {
    return NextResponse.json({
      items: [],
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      truncated: isCandidatePoolTruncated,
    });
  }

  // Fetch messages, handoff messages, and transcripts ONLY for the items on the requested page
  const pageConversationIds = result.items
    .filter((item) => item.kind === "ai" || item.kind === "mixed")
    .map((item) => item.id);
  const pageHandoffIds = result.items
    .filter((item) => item.handoffId)
    .map((item) => item.handoffId as string);

  const [pageMessagesResult, pageHandoffMessagesResult, pageTranscriptsResult] = await Promise.all([
    pageConversationIds.length > 0
      ? supabase.from("messages")
          .select("conversation_id, role, content, created_at, sources")
          .in("conversation_id", pageConversationIds)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as MessageRow[], error: null }),
    pageHandoffIds.length > 0
      ? supabase.from("handoff_messages")
          .select("id, handoff_id, role, content, created_at")
          .in("handoff_id", pageHandoffIds)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as HandoffMessageRow[], error: null }),
    pageHandoffIds.length > 0
      ? supabase.from("handoff_requests")
          .select("id, transcript")
          .in("id", pageHandoffIds)
      : Promise.resolve({ data: [] as HandoffTranscriptRow[], error: null }),
  ]);

  if (pageMessagesResult.error || pageHandoffMessagesResult.error || pageTranscriptsResult.error) {
    console.error("[history] page-hydration-failed");
    return NextResponse.json({ error: "Unable to load conversation history." }, { status: 500 });
  }

  const messagesByConversation = new Map<string, MessageRow[]>();
  for (const message of pageMessagesResult.data ?? []) {
    const list = messagesByConversation.get(message.conversation_id) ?? [];
    list.push(message);
    messagesByConversation.set(message.conversation_id, list);
  }

  const handoffMessagesById = new Map<string, HandoffMessageRow[]>();
  for (const message of pageHandoffMessagesResult.data ?? []) {
    const list = handoffMessagesById.get(message.handoff_id) ?? [];
    list.push(message);
    handoffMessagesById.set(message.handoff_id, list);
  }

  const transcriptsByHandoffId = new Map<string, Array<{ role: string; content: string }>>();
  for (const row of pageTranscriptsResult.data ?? []) {
    const parsed = Array.isArray(row.transcript)
      ? row.transcript.filter((item): item is { role: string; content: string } =>
        Boolean(item && typeof item === "object" && typeof (item as { content?: unknown }).content === "string"),
      )
      : [];
    transcriptsByHandoffId.set(row.id, parsed);
  }

  // Populate accurate previews, titles, classifications, and activity timestamps for only the requested page
  const populatedItems = result.items.map((item) => {
    const convRows = messagesByConversation.get(item.id);
    const handoffRows = item.handoffId ? handoffMessagesById.get(item.handoffId) : undefined;
    const transcript = item.handoffId ? (transcriptsByHandoffId.get(item.handoffId) ?? []) : [];

    let title = item.title;
    let preview = item.preview;
    let firstActivityAt = item.firstActivityAt;
    let lastActivityAt = item.lastActivityAt;
    let kind = item.kind;

    if (convRows && convRows.length > 0) {
      const firstUserMsg = convRows.find((r) => r.role === "user")?.content;
      if (!title || title === "AI conversation") {
        title = snippet(firstUserMsg || "AI conversation", 80);
      }
      const lastConvMsg = convRows.at(-1);
      if (item.kind === "ai") {
        preview = snippet(lastConvMsg?.content || firstUserMsg || "No messages recorded.");
        firstActivityAt = convRows[0]?.created_at || firstActivityAt;
        lastActivityAt = lastConvMsg?.created_at || lastActivityAt;
      } else if (item.kind === "mixed") {
        firstActivityAt = convRows[0]?.created_at || firstActivityAt;
        if (lastConvMsg?.created_at && lastConvMsg.created_at > lastActivityAt) {
          lastActivityAt = lastConvMsg.created_at;
        }
      }
    }

    if (item.handoffId) {
      const transcriptUserContent = transcript.find((t) => t.role === "user")?.content;
      if (item.kind === "handoff") {
        if (!title || title === "AI conversation") {
          title = snippet(preview || transcriptUserContent || title, 80);
        }
        const hasAiRole = transcript.some((t) => t.role === "assistant");
        const hasHumanReply = handoffRows ? handoffRows.some((r) => r.role === "human") : false;
        if (hasAiRole && hasHumanReply) {
          kind = "mixed";
        }
      }

      if (handoffRows && handoffRows.length > 0) {
        const latestPersisted = handoffRows.at(-1);
        if (latestPersisted) {
          preview = snippet(latestPersisted.content || preview);
          if (latestPersisted.created_at > lastActivityAt) {
            lastActivityAt = latestPersisted.created_at;
          }
        }
      }
    }

    return {
      id: item.id,
      kind,
      handoffId: item.handoffId,
      title: title || "AI conversation",
      customer: item.customer,
      status: item.status,
      firstActivityAt,
      lastActivityAt,
      preview: preview || "No messages recorded.",
      archived: item.archived,
    };
  });

  if (isCandidatePoolTruncated) {
    console.warn("[history] candidate-pool-truncated", { maxCandidateRows, page, total: result.total });
  }

  return NextResponse.json({
    items: populatedItems,
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
    truncated: isCandidatePoolTruncated,
  });
}
