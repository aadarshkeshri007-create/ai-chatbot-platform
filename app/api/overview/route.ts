import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type DailyBucket = {
  date: string;
  label: string;
  conversations: number;
  handoffs: number;
  leads: number;
};

function isoDateKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function buildLast14Days(): DailyBucket[] {
  const buckets: DailyBucket[] = [];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  for (let offset = 13; offset >= 0; offset--) {
    const day = new Date(today.getTime() - offset * 86_400_000);
    const key = day.toISOString().slice(0, 10);
    const label = day.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    buckets.push({ date: key, label, conversations: 0, handoffs: 0, leads: 0 });
  }
  return buckets;
}

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("assistant_id, assistant_name, business_name")
      .eq("id", user.id)
      .maybeSingle();

    const assistantId = profile?.assistant_id ?? null;
    const admin = createAdminClient();
    const sinceIso = new Date(Date.now() - 14 * 86_400_000).toISOString();

    const [
      docsResult,
      ownerConvsResult,
      visitorConvsResult,
      handoffsResult,
      leadsResult,
      feedbackResult,
      installResult,
    ] = await Promise.all([
      supabase
        .from("documents")
        .select("id, status, chunk_count")
        .eq("user_id", user.id),
      supabase
        .from("conversations")
        .select("id, is_test, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1000),
      assistantId
        ? admin
            .from("conversations")
            .select("id, is_test, created_at")
            .eq("assistant_id", assistantId)
            .is("user_id", null)
            .order("created_at", { ascending: false })
            .limit(1000)
        : Promise.resolve({ data: [] as { id: string; is_test: boolean; created_at: string }[], error: null }),
      supabase
        .from("handoff_requests")
        .select("id, status, archived_at, created_at")
        .eq("owner_user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1000),
      assistantId
        ? admin
            .from("leads")
            .select("id, webhook_delivery_status, created_at")
            .eq("assistant_id", assistantId)
            .order("created_at", { ascending: false })
            .limit(1000)
        : Promise.resolve({ data: [] as { id: string; webhook_delivery_status?: string; created_at: string }[], error: null }),
      supabase
        .from("assistant_answer_feedback")
        .select("id, feedback_type, category, comment, created_at, conversation_id")
        .eq("owner_user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("widget_installation_checks")
        .select("id, status, verified_at")
        .eq("owner_user_id", user.id)
        .eq("status", "verified")
        .order("verified_at", { ascending: false })
        .limit(1),
    ]);

    const docs = docsResult.data ?? [];
    const ownerConvs = ownerConvsResult.data ?? [];
    const visitorConvs = visitorConvsResult.data ?? [];
    const handoffs = handoffsResult.data ?? [];
    const leads = leadsResult.error ? [] : (leadsResult.data ?? []);
    const feedback = feedbackResult.error ? [] : (feedbackResult.data ?? []);
    const widgetVerified = Boolean(!installResult.error && installResult.data && installResult.data.length > 0);

    // Combine conversation IDs for cited-answer ratio (strictly capped to latest 250)
    const allConversationIds = [...visitorConvs, ...ownerConvs]
      .slice(0, 250)
      .map((c) => c.id);

    let totalAssistantReplies = 0;
    let citedAssistantReplies = 0;

    if (allConversationIds.length > 0) {
      const { data: msgRows } = await admin
        .from("messages")
        .select("sources, created_at")
        .in("conversation_id", allConversationIds)
        .eq("role", "assistant")
        .gte("created_at", sinceIso)
        .limit(2000);

      if (msgRows) {
        totalAssistantReplies = msgRows.length;
        citedAssistantReplies = msgRows.filter(
          (row) => Array.isArray(row.sources) && row.sources.length > 0,
        ).length;
      }
    }

    const citedRate =
      totalAssistantReplies > 0
        ? Math.round((citedAssistantReplies / totalAssistantReplies) * 100)
        : null;

    // Daily 14-day chart buckets
    const buckets = buildLast14Days();
    const bucketMap = new Map(buckets.map((b) => [b.date, b]));

    for (const conv of [...visitorConvs, ...ownerConvs]) {
      const key = isoDateKey(conv.created_at);
      if (key && bucketMap.has(key)) bucketMap.get(key)!.conversations += 1;
    }
    for (const handoff of handoffs) {
      const key = isoDateKey(handoff.created_at);
      if (key && bucketMap.has(key)) bucketMap.get(key)!.handoffs += 1;
    }
    for (const lead of leads) {
      const key = isoDateKey(lead.created_at);
      if (key && bucketMap.has(key)) bucketMap.get(key)!.leads += 1;
    }

    const docStats = {
      total: docs.length,
      processed: docs.filter((d) => d.status === "processed").length,
      pending: docs.filter((d) => d.status === "uploaded" || d.status === "processing").length,
      failed: docs.filter((d) => d.status === "failed").length,
      chunks: docs.reduce((sum, d) => sum + (typeof d.chunk_count === "number" ? d.chunk_count : 0), 0),
    };

    const handoffStats = {
      total: handoffs.length,
      open: handoffs.filter((h) => !h.archived_at && h.status === "open").length,
      inProgress: handoffs.filter((h) => !h.archived_at && h.status === "in_progress").length,
      waiting: handoffs.filter((h) => !h.archived_at && h.status === "waiting_for_customer").length,
      resolved: handoffs.filter((h) => !h.archived_at && h.status === "resolved").length,
      archived: handoffs.filter((h) => Boolean(h.archived_at)).length,
    };

    const leadStats = {
      available: !leadsResult.error,
      total: leads.length,
      acknowledged: leads.filter((l) => l.webhook_delivery_status === "acknowledged").length,
      pending: leads.filter((l) => l.webhook_delivery_status === "pending").length,
      failed: leads.filter((l) => l.webhook_delivery_status === "failed").length,
      uncertain: leads.filter((l) => !l.webhook_delivery_status || l.webhook_delivery_status === "uncertain").length,
    };

    const feedbackStats = {
      helpful: feedback.filter((f) => f.feedback_type === "helpful").length,
      notHelpful: feedback.filter((f) => f.feedback_type === "not_helpful").length,
      reported: feedback.filter((f) => f.feedback_type === "report_issue").length,
      recentFlagged: feedback
        .filter((f) => f.feedback_type !== "helpful")
        .slice(0, 5)
        .map((f) => ({
          id: f.id,
          type: f.feedback_type,
          category: f.category,
          comment: f.comment,
          conversationId: f.conversation_id,
          createdAt: f.created_at,
        })),
    };

    return NextResponse.json(
      {
        assistantName: profile?.assistant_name ?? "AI Support",
        businessName: profile?.business_name ?? "Your workspace",
        widgetVerified,
        conversations: {
          total: ownerConvs.length + visitorConvs.length,
          live: visitorConvs.length,
          test: ownerConvs.length,
        },
        grounding: {
          totalAssistantReplies,
          citedAssistantReplies,
          citedRate,
        },
        documents: docStats,
        handoffs: handoffStats,
        leads: leadStats,
        feedback: feedbackStats,
        dailyActivity: buckets,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[api.overview] failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json(
      { error: "Unable to load workspace metrics right now." },
      { status: 500 },
    );
  }
}
