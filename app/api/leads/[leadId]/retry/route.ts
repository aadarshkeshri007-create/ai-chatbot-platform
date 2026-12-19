import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingSchemaFieldError } from "@/lib/supabase/error";
import {
  createLeadWebhookPayload,
  deliverLeadToWebhook,
  describeLeadWebhookFailure,
} from "@/lib/lead-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(
  _request: Request,
  context: { params: Promise<{ leadId: string }> },
) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { leadId } = await context.params;
    if (!leadId || !UUID_PATTERN.test(leadId)) {
      return NextResponse.json({ error: "Invalid lead identifier." }, { status: 400 });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("assistant_id")
      .eq("id", user.id)
      .maybeSingle();

    if (!profile?.assistant_id) {
      return NextResponse.json({ error: "Assistant settings are unavailable." }, { status: 409 });
    }

    const admin = createAdminClient();
    let trackingAvailable = true;

    let { data: lead, error: leadError } = await admin
      .from("leads")
      .select("id, name, email, phone, question, created_at, webhook_delivery_status, webhook_attempts, webhook_last_error, webhook_acknowledged_at")
      .eq("id", leadId)
      .eq("assistant_id", profile.assistant_id)
      .maybeSingle();

    if (isMissingSchemaFieldError(leadError)) {
      trackingAvailable = false;
      ({ data: lead, error: leadError } = await admin
        .from("leads")
        .select("id, name, email, question, created_at")
        .eq("id", leadId)
        .eq("assistant_id", profile.assistant_id)
        .maybeSingle());
    }

    if (leadError) {
      console.error("[leads.retry] lookup-failed");
      return NextResponse.json({ error: "Unable to load lead record." }, { status: 500 });
    }

    if (!lead) {
      return NextResponse.json({ error: "Lead not found." }, { status: 404 });
    }

    const typedLead = lead as {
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

    const previousAttempts = typeof typedLead.webhook_attempts === "number" ? typedLead.webhook_attempts : 0;
    const nextAttempts = previousAttempts + 1;

    const deliveryResult = await deliverLeadToWebhook(
      process.env.N8N_WEBHOOK_URL,
      createLeadWebhookPayload(
        {
          name: typedLead.name,
          email: typedLead.email,
          question: typedLead.question,
          ...(typedLead.phone ? { phone: typedLead.phone } : {}),
        },
        new Date(typedLead.created_at),
      ),
      process.env.N8N_WEBHOOK_SECRET,
    );

    if (deliveryResult.ok) {
      const acknowledgedAt = new Date().toISOString();
      if (trackingAvailable) {
        const { error: updateError } = await admin
          .from("leads")
          .update({
            webhook_delivery_status: "acknowledged",
            webhook_acknowledged_at: acknowledgedAt,
            webhook_attempts: nextAttempts,
            webhook_last_error: null,
          })
          .eq("id", typedLead.id)
          .eq("assistant_id", profile.assistant_id);
        if (updateError && !isMissingSchemaFieldError(updateError)) {
          console.error("[leads.retry] status-update-failed");
        }
      }

      return NextResponse.json(
        {
          ok: true,
          lead: {
            id: typedLead.id,
            name: typedLead.name,
            email: typedLead.email,
            phone: typedLead.phone ?? null,
            question: typedLead.question,
            created_at: typedLead.created_at,
            webhook_delivery_status: "acknowledged",
            webhook_attempts: nextAttempts,
            webhook_last_error: null,
            webhook_acknowledged_at: acknowledgedAt,
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const failure = describeLeadWebhookFailure(deliveryResult);
    const nextStatus = deliveryResult.reason === "timeout" ? "uncertain" : "failed";

    if (trackingAvailable) {
      const { error: updateError } = await admin
        .from("leads")
        .update({
          webhook_delivery_status: nextStatus,
          webhook_attempts: nextAttempts,
          webhook_last_error: failure.code,
        })
        .eq("id", typedLead.id)
        .eq("assistant_id", profile.assistant_id);
      if (updateError && !isMissingSchemaFieldError(updateError)) {
        console.error("[leads.retry] failure-status-update-failed");
      }
    }

    return NextResponse.json(
      {
        ok: false,
        error: failure.message,
        code: failure.code,
        lead: {
          id: typedLead.id,
          name: typedLead.name,
          email: typedLead.email,
          question: typedLead.question,
          created_at: typedLead.created_at,
          webhook_delivery_status: nextStatus,
          webhook_attempts: nextAttempts,
          webhook_last_error: failure.code,
          webhook_acknowledged_at: typedLead.webhook_acknowledged_at ?? null,
        },
      },
      { status: failure.status, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("[leads.retry] unexpected-error");
    return NextResponse.json({ error: "Unable to retry webhook delivery right now." }, { status: 500 });
  }
}
