import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const supabaseEnv = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
  const geminiEnv = Boolean(process.env.GEMINI_API_KEY?.trim());
  const webhookConfigured = Boolean(
    process.env.N8N_WEBHOOK_URL?.trim() && process.env.N8N_WEBHOOK_SECRET?.trim(),
  );
  const redisConfigured = Boolean(
    process.env.UPSTASH_REDIS_REST_URL?.trim() && process.env.UPSTASH_REDIS_REST_TOKEN?.trim(),
  );

  let database: "ok" | "unavailable" = "unavailable";

  if (supabaseEnv) {
    try {
      const admin = createAdminClient();
      const probe = admin
        .from("profiles")
        .select("id", { head: true, count: "exact" })
        .limit(1);
      const result = await Promise.race([
        probe,
        new Promise<{ error: Error }>((resolve) =>
          setTimeout(() => resolve({ error: new Error("timeout") }), 3000),
        ),
      ]);
      database = result.error ? "unavailable" : "ok";
    } catch {
      database = "unavailable";
    }
  }

  const ok = supabaseEnv && database === "ok";
  return NextResponse.json(
    {
      ok,
      status: ok ? "healthy" : "degraded",
      timestamp: new Date().toISOString(),
      checks: {
        supabaseEnv,
        database,
        geminiEnv,
        webhookConfigured,
        redisConfigured,
      },
    },
    {
      status: ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
