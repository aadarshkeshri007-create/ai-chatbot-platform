import { NextResponse } from "next/server";
import { createHandoffAccessToken } from "@/lib/handoff";
import { createLeadWebhookPayload, deliverLeadToWebhook, describeLeadWebhookFailure, parseLeadInput } from "@/lib/lead-webhook";
import { publicChatJson, publicChatOptions, hasDisallowedPublicChatOrigin, isAllowedAssistantOrigin } from "@/lib/public-chat-cors";
import { checkPublicChatRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isMissingSchemaFieldError } from "@/lib/supabase/error";

export const runtime = "nodejs";

const assistantIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_REQUEST_BYTES = 8 * 1024;

export function OPTIONS(request: Request) {
  if (hasDisallowedPublicChatOrigin(request)) {
    return publicChatJson(request, { success: false, message: "This website is not allowed to submit leads." }, { status: 403 });
  }
  return publicChatOptions(request);
}

export async function POST(request: Request) {
  if (hasDisallowedPublicChatOrigin(request)) {
    return publicChatJson(request, { success: false, message: "This website is not allowed to submit leads." }, { status: 403 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) {
    return publicChatJson(request, { success: false, message: "Please check your details and try again." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return publicChatJson(request, { success: false, message: "Please check your details and try again." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return publicChatJson(request, { success: false, message: "Please check your details and try again." }, { status: 400 });
  }
  const record = body as Record<string, unknown>;
  if (Object.keys(record).some((key) => !["assistant_id", "name", "email", "phone", "question", "request_id"].includes(key))) {
    return publicChatJson(request, { success: false, message: "Please check your details and try again." }, { status: 400 });
  }
  const lead = parseLeadInput(record);
  const assistantId = record.assistant_id;
  if (!lead || typeof assistantId !== "string" || !assistantIdPattern.test(assistantId)) {
    return publicChatJson(request, { success: false, message: "Please enter your name, a valid email, a valid phone number if provided, and your question." }, { status: 400 });
  }
  if (record.request_id !== undefined && record.request_id !== null && (typeof record.request_id !== "string" || !requestIdPattern.test(record.request_id))) {
    return publicChatJson(request, { success: false, message: "Please check your details and try again." }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    let { data: profile, error } = await admin.from("profiles")
      .select("id, assistant_id, allowed_domains, handoff_enabled")
      .eq("assistant_id", assistantId)
      .maybeSingle();
    if (isMissingSchemaFieldError(error)) {
      ({ data: profile, error } = await admin.from("profiles")
        .select("id, assistant_id, allowed_domains")
        .eq("assistant_id", assistantId)
        .maybeSingle());
    }
    if (error) {
      console.error("[lead-webhook]", { stage: "assistant-lookup", code: "ASSISTANT_LOOKUP_FAILED" });
      return publicChatJson(request, { success: false, message: "Lead submission is temporarily unavailable. Please try again." }, { status: 503 });
    }
    if (!profile || !isAllowedAssistantOrigin(request, profile.allowed_domains)) {
      return publicChatJson(request, { success: false, message: "This assistant is not available from this website." }, { status: 403 }, profile?.allowed_domains);
    }

    const rateLimit = await checkPublicChatRateLimit(request, assistantId);
    if (rateLimit.status === "service_unavailable") {
      return publicChatJson(request, { success: false, message: "Lead submission is temporarily unavailable. Please try again." }, { status: 503 }, profile.allowed_domains);
    }
    if (rateLimit.status === "rate_limited") {
      const response = publicChatJson(request, { success: false, message: "Please wait a moment before trying again." }, { status: 429 }, profile.allowed_domains);
      if (rateLimit.retryAfter) response.headers.set("Retry-After", String(rateLimit.retryAfter));
      return response;
    }

    // 1. Deduplication check: protect against rapid repeat clicks or retries within 60s
    const recentCutoff = new Date(Date.now() - 60_000).toISOString();
    let { data: existingLead, error: dedupError } = await admin
      .from("leads")
      .select("id, created_at, webhook_delivery_status, webhook_attempts, webhook_last_error")
      .eq("assistant_id", assistantId)
      .eq("email", lead.email)
      .eq("question", lead.question)
      .gte("created_at", recentCutoff)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (isMissingSchemaFieldError(dedupError)) {
      ({ data: existingLead, error: dedupError } = await admin
        .from("leads")
        .select("id, created_at")
        .eq("assistant_id", assistantId)
        .eq("email", lead.email)
        .eq("question", lead.question)
        .gte("created_at", recentCutoff)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle());
    }

    if (dedupError) {
      console.error("[lead-intake]", { stage: "deduplication", code: "LEAD_DEDUPLICATION_CHECK_FAILED" });
      return publicChatJson(request, {
        success: false,
        message: "Lead submission is temporarily unavailable. Please try again.",
      }, { status: 503 }, profile.allowed_domains);
    }

    if (existingLead) {
      const typedLead = existingLead as {
        id: string;
        created_at: string;
        webhook_delivery_status?: string;
        webhook_attempts?: number;
        webhook_last_error?: string | null;
      };

      if (typedLead.webhook_delivery_status === "acknowledged") {
        return publicChatJson(request, {
          success: true,
          message: "Lead submitted successfully",
          lead_id: typedLead.id,
          deduplicated: true,
          delivered: true,
        }, undefined, profile.allowed_domains);
      }

      if (typedLead.webhook_delivery_status === "uncertain") {
        return publicChatJson(request, {
          success: true,
          message: "Lead submitted successfully",
          lead_id: typedLead.id,
          deduplicated: true,
          delivered: false,
          delivery_code: "N8N_DELIVERY_UNCERTAIN",
          uncertain: true,
        }, undefined, profile.allowed_domains);
      }

      if (typedLead.webhook_delivery_status === "failed") {
        const attempts = typedLead.webhook_attempts ?? 0;
        if (attempts < 3) {
          const retryResult = await deliverLeadToWebhook(
            process.env.N8N_WEBHOOK_URL,
            createLeadWebhookPayload(lead, new Date(typedLead.created_at)),
            process.env.N8N_WEBHOOK_SECRET,
          );
          if (retryResult.ok) {
            let statusPersisted = false;
            try {
              const { error: updateError } = await admin.from("leads").update({
                webhook_delivery_status: "acknowledged",
                webhook_acknowledged_at: new Date().toISOString(),
                webhook_attempts: attempts + 1,
                webhook_last_error: null,
              }).eq("id", typedLead.id);
              if (updateError && !isMissingSchemaFieldError(updateError)) {
                console.error("[lead-webhook]", { stage: "status-update", code: "LEAD_STATUS_UPDATE_FAILED" });
              } else {
                statusPersisted = !updateError;
              }
            } catch {
              // Ignore schema mismatch
            }
            return publicChatJson(request, {
              success: true,
              message: "Lead submitted successfully",
              lead_id: typedLead.id,
              deduplicated: true,
              delivered: true,
              ...(!statusPersisted ? { delivery_status_persisted: false } : {}),
            }, undefined, profile.allowed_domains);
          }

          const failure = describeLeadWebhookFailure(retryResult);
          const isTimeout = retryResult.reason === "timeout";
          let statusPersisted = false;
          try {
            const { error: updateError } = await admin.from("leads").update({
              webhook_delivery_status: isTimeout ? "uncertain" : "failed",
              webhook_attempts: attempts + 1,
              webhook_last_error: failure.code,
            }).eq("id", typedLead.id);
            if (updateError && !isMissingSchemaFieldError(updateError)) {
              console.error("[lead-webhook]", { stage: "status-update", code: "LEAD_STATUS_UPDATE_FAILED" });
            } else {
              statusPersisted = !updateError;
            }
          } catch {
            // Ignore schema mismatch
          }
          return publicChatJson(request, {
            success: true,
            message: "Lead submitted successfully",
            lead_id: typedLead.id,
            deduplicated: true,
            delivered: false,
            delivery_code: failure.code,
            ...(isTimeout ? { uncertain: true } : {}),
            ...(!statusPersisted ? { delivery_status_persisted: false } : {}),
          }, undefined, profile.allowed_domains);
        }

        return publicChatJson(request, {
          success: true,
          message: "Lead submitted successfully",
          lead_id: typedLead.id,
          deduplicated: true,
          delivered: false,
          delivery_code: typedLead.webhook_last_error || "MAX_DELIVERY_ATTEMPTS_EXCEEDED",
        }, undefined, profile.allowed_domains);
      }

      return publicChatJson(request, {
        success: true,
        message: "Lead submitted successfully",
        lead_id: typedLead.id,
        deduplicated: true,
      }, undefined, profile.allowed_domains);
    }

    // 2. Persist lead durably into public.leads before informing visitor
    const leadInsertPayload: Record<string, unknown> = {
      assistant_id: assistantId,
      name: lead.name,
      email: lead.email,
      ...(lead.phone ? { phone: lead.phone } : {}),
      question: lead.question,
      webhook_delivery_status: "pending",
      webhook_attempts: 0,
    };
    if (typeof record.request_id === "string") {
      leadInsertPayload.request_id = record.request_id;
    }

    let { data: savedLead, error: insertError } = await admin
      .from("leads")
      .insert(leadInsertPayload)
      .select("id, created_at")
      .single();

    if (isMissingSchemaFieldError(insertError)) {
      const trackingOnlyPayload: Record<string, unknown> = {
        assistant_id: assistantId,
        name: lead.name,
        email: lead.email,
        question: lead.question,
        webhook_delivery_status: "pending",
        webhook_attempts: 0,
      };
      if (typeof record.request_id === "string") {
        trackingOnlyPayload.request_id = record.request_id;
      }
      ({ data: savedLead, error: insertError } = await admin
        .from("leads")
        .insert(trackingOnlyPayload)
        .select("id, created_at")
        .single());
      if (isMissingSchemaFieldError(insertError)) {
        ({ data: savedLead, error: insertError } = await admin
          .from("leads")
          .insert({
            assistant_id: assistantId,
            name: lead.name,
            email: lead.email,
            question: lead.question,
          })
          .select("id, created_at")
          .single());
      }
    }

    if (insertError) {
      if (insertError.code === "23505") {
        if (typeof record.request_id === "string") {
          let { data: racedLead, error: racedError } = await admin
            .from("leads")
            .select("id, created_at, webhook_delivery_status, webhook_attempts, webhook_last_error")
            .eq("assistant_id", assistantId)
            .eq("request_id", record.request_id)
            .maybeSingle();

          if (isMissingSchemaFieldError(racedError)) {
            ({ data: racedLead, error: racedError } = await admin
              .from("leads")
              .select("id, created_at")
              .eq("assistant_id", assistantId)
              .eq("request_id", record.request_id)
              .maybeSingle());
          }

          if (!racedError && racedLead) {
            const typedRacedLead = racedLead as {
              id: string;
              created_at: string;
              webhook_delivery_status?: string;
              webhook_attempts?: number;
              webhook_last_error?: string | null;
            };

            if (typedRacedLead.webhook_delivery_status === "acknowledged") {
              return publicChatJson(request, {
                success: true,
                message: "Lead submitted successfully",
                lead_id: typedRacedLead.id,
                deduplicated: true,
                delivered: true,
              }, undefined, profile.allowed_domains);
            }

            if (typedRacedLead.webhook_delivery_status === "uncertain") {
              return publicChatJson(request, {
                success: true,
                message: "Lead submitted successfully",
                lead_id: typedRacedLead.id,
                deduplicated: true,
                delivered: false,
                delivery_code: "N8N_DELIVERY_UNCERTAIN",
                uncertain: true,
              }, undefined, profile.allowed_domains);
            }

            if (typedRacedLead.webhook_delivery_status === "failed") {
              return publicChatJson(request, {
                success: true,
                message: "Lead submitted successfully",
                lead_id: typedRacedLead.id,
                deduplicated: true,
                delivered: false,
                delivery_code: typedRacedLead.webhook_last_error || "LEAD_DELIVERY_FAILED",
              }, undefined, profile.allowed_domains);
            }

            return publicChatJson(request, {
              success: true,
              message: "Lead submitted successfully",
              lead_id: typedRacedLead.id,
              deduplicated: true,
            }, undefined, profile.allowed_domains);
          }
        }

        console.error("[lead-intake]", { stage: "persistence-collision", code: "LEAD_PERSISTENCE_COLLISION_UNRESOLVED" });
        return publicChatJson(request, {
          success: false,
          message: "Lead submission is temporarily unavailable. Please try again.",
        }, { status: 503 }, profile.allowed_domains);
      }

      console.error("[lead-intake]", { stage: "persistence", code: "LEAD_PERSISTENCE_FAILED" });
      return publicChatJson(request, {
        success: false,
        message: "Lead submission is temporarily unavailable. Please try again.",
      }, { status: 503 }, profile.allowed_domains);
    }

    if (!savedLead) {
      console.error("[lead-intake]", { stage: "persistence", code: "LEAD_PERSISTENCE_FAILED" });
      return publicChatJson(request, {
        success: false,
        message: "Lead submission is temporarily unavailable. Please try again.",
      }, { status: 503 }, profile.allowed_domains);
    }

    // 3. Sync to owner's dashboard handoff inbox so the business can see and act on it
    if (profile.id && profile.handoff_enabled !== false) {
      try {
        const access = createHandoffAccessToken();
        let { error: handoffInsertError } = await admin.from("handoff_requests").insert({
          assistant_id: assistantId,
          owner_user_id: profile.id,
          customer_name: lead.name,
          customer_email: lead.email,
          ...(lead.phone ? { customer_phone: lead.phone } : {}),
          reason: lead.question,
          latest_message: lead.question,
          transcript: [{ role: "user", content: lead.question }],
          public_token_hash: access.hash,
          status: "open",
        });
        if (isMissingSchemaFieldError(handoffInsertError)) {
          ({ error: handoffInsertError } = await admin.from("handoff_requests").insert({
            assistant_id: assistantId,
            owner_user_id: profile.id,
            customer_name: lead.name,
            customer_email: lead.email,
            reason: lead.question,
            latest_message: lead.question,
            transcript: [{ role: "user", content: lead.question }],
            public_token_hash: access.hash,
            status: "open",
          }));
        }
        if (handoffInsertError) {
          console.error("[lead-intake]", { stage: "handoff-sync", code: "HANDOFF_SYNC_FAILED" });
        }
      } catch {
        console.error("[lead-intake]", { stage: "handoff-sync", code: "HANDOFF_SYNC_DEFERRED" });
      }
    }

    // 4. Deliver lead to configured n8n webhook (decoupled from lead persistence)
    const result = await deliverLeadToWebhook(
      process.env.N8N_WEBHOOK_URL,
      createLeadWebhookPayload(lead, new Date(savedLead.created_at)),
      process.env.N8N_WEBHOOK_SECRET,
    );

    if (!result.ok) {
      const failure = describeLeadWebhookFailure(result);
      const isTimeout = result.reason === "timeout";
      let statusPersisted = false;
      try {
        const { error: updateError } = await admin.from("leads").update({
          webhook_delivery_status: isTimeout ? "uncertain" : "failed",
          webhook_attempts: 1,
          webhook_last_error: failure.code,
        }).eq("id", savedLead.id);
        if (updateError && !isMissingSchemaFieldError(updateError)) {
          console.error("[lead-webhook]", { stage: "status-update", code: "LEAD_STATUS_UPDATE_FAILED" });
        } else {
          statusPersisted = !updateError;
        }
      } catch {
        // Ignore schema mismatch
      }

      console.error("[lead-webhook]", {
        stage: "delivery",
        code: failure.code,
        lead_id: savedLead.id,
        ...(failure.upstreamStatus ? { status: failure.upstreamStatus } : {}),
      });

      return publicChatJson(request, {
        success: true,
        message: "Lead submitted successfully",
        lead_id: savedLead.id,
        delivered: false,
        delivery_code: failure.code,
        ...(isTimeout ? { uncertain: true } : {}),
        ...(!statusPersisted ? { delivery_status_persisted: false } : {}),
      }, undefined, profile.allowed_domains);
    }

    let statusPersisted = false;
    try {
      const { error: updateError } = await admin.from("leads").update({
        webhook_delivery_status: "acknowledged",
        webhook_acknowledged_at: new Date().toISOString(),
        webhook_attempts: 1,
        webhook_last_error: null,
      }).eq("id", savedLead.id);
      if (updateError && !isMissingSchemaFieldError(updateError)) {
        console.error("[lead-webhook]", { stage: "status-update", code: "LEAD_STATUS_UPDATE_FAILED" });
      } else {
        statusPersisted = !updateError;
      }
    } catch {
      // Ignore schema mismatch
    }

    return publicChatJson(request, {
      success: true,
      message: "Lead submitted successfully",
      lead_id: savedLead.id,
      delivered: true,
      ...(!statusPersisted ? { delivery_status_persisted: false } : {}),
    }, undefined, profile.allowed_domains);
  } catch {
    console.error("[lead-webhook]", { stage: "request", code: "LEAD_REQUEST_FAILED" });
    return publicChatJson(request, { success: false, message: "Lead submission is temporarily unavailable. Please try again." }, { status: 503 });
  }
}

const ALLOWED_STATUS_FILTERS = new Set(["acknowledged", "failed", "pending", "uncertain"]);

export async function GET(request: Request) {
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
      .select("assistant_id")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile?.assistant_id) {
      return NextResponse.json(
        {
          leads: [],
          summary: { total: 0, acknowledged: 0, failed: 0, pending: 0, uncertain: 0 },
          trackingAvailable: true,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const statusParam = new URL(request.url).searchParams.get("status") ?? "all";
    const admin = createAdminClient();
    let trackingAvailable = true;

    type LeadDbRow = {
      id: string;
      name: string;
      email: string;
      phone?: string | null;
      question: string;
      created_at: string;
      webhook_delivery_status?: string | null;
      webhook_attempts?: number | null;
      webhook_last_error?: string | null;
      webhook_acknowledged_at?: string | null;
    };
    let rows: LeadDbRow[] | null = null;
    let error: { code?: string; message?: string } | null = null;
    const primaryResult = await admin
      .from("leads")
      .select("id, name, email, phone, question, created_at, webhook_delivery_status, webhook_attempts, webhook_last_error, webhook_acknowledged_at")
      .eq("assistant_id", profile.assistant_id)
      .order("created_at", { ascending: false })
      .limit(200);
    rows = primaryResult.data as LeadDbRow[] | null;
    error = primaryResult.error;

    if (isMissingSchemaFieldError(error)) {
      const trackingOnlyResult = await admin
        .from("leads")
        .select("id, name, email, question, created_at, webhook_delivery_status, webhook_attempts, webhook_last_error, webhook_acknowledged_at")
        .eq("assistant_id", profile.assistant_id)
        .order("created_at", { ascending: false })
        .limit(200);
      if (!isMissingSchemaFieldError(trackingOnlyResult.error)) {
        rows = trackingOnlyResult.data as LeadDbRow[] | null;
        error = trackingOnlyResult.error;
      } else {
        trackingAvailable = false;
        const fallbackResult = await admin
          .from("leads")
          .select("id, name, email, question, created_at")
          .eq("assistant_id", profile.assistant_id)
          .order("created_at", { ascending: false })
          .limit(200);
        rows = fallbackResult.data as LeadDbRow[] | null;
        error = fallbackResult.error;
      }
    }

    if (error) {
      console.error("[leads.list] query-failed");
      return NextResponse.json({ error: "Unable to load leads right now." }, { status: 500 });
    }

    const normalized = ((rows ?? []) as LeadDbRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone ?? null,
      question: row.question,
      created_at: row.created_at,
      webhook_delivery_status:
        row.webhook_delivery_status && ALLOWED_STATUS_FILTERS.has(row.webhook_delivery_status)
          ? row.webhook_delivery_status
          : "uncertain",
      webhook_attempts: typeof row.webhook_attempts === "number" ? row.webhook_attempts : 0,
      webhook_last_error: row.webhook_last_error ?? null,
      webhook_acknowledged_at: row.webhook_acknowledged_at ?? null,
    }));

    const summary = {
      total: normalized.length,
      acknowledged: normalized.filter((l) => l.webhook_delivery_status === "acknowledged").length,
      failed: normalized.filter((l) => l.webhook_delivery_status === "failed").length,
      pending: normalized.filter((l) => l.webhook_delivery_status === "pending").length,
      uncertain: normalized.filter((l) => l.webhook_delivery_status === "uncertain").length,
    };

    const filtered = ALLOWED_STATUS_FILTERS.has(statusParam)
      ? normalized.filter((lead) => lead.webhook_delivery_status === statusParam)
      : normalized;

    return NextResponse.json(
      { leads: filtered, summary, trackingAvailable },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("[leads.list] unexpected-error");
    return NextResponse.json({ error: "Unable to load leads right now." }, { status: 500 });
  }
}
