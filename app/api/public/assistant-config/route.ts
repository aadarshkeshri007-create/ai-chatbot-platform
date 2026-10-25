import { createAdminClient } from "@/lib/supabase/admin";
import {
  createPublicAssistantConfigHandlers,
  type PublicAssistantConfigRecord,
} from "@/lib/public-assistant-config";
import { checkAssistantConfigRateLimit } from "@/lib/rate-limit";
import { isMissingSchemaFieldError } from "@/lib/supabase/error";

type CachedConfig = {
  data: PublicAssistantConfigRecord | null;
  error?: unknown;
  expiresAt: number;
};
const configCache = new Map<string, CachedConfig>();

const handlers = createPublicAssistantConfigHandlers(
  async (assistantId) => {
    const cached = configCache.get(assistantId);
    if (cached && cached.expiresAt > Date.now()) {
      return { data: cached.data, error: cached.error };
    }

    const supabase = createAdminClient();
    const current = await supabase
      .from("profiles")
      .select("brand_color, allowed_domains, handoff_enabled, handoff_intro")
      .eq("assistant_id", assistantId)
      .maybeSingle();

    if (!isMissingSchemaFieldError(current.error)) {
      if (!current.error) {
        configCache.set(assistantId, {
          data: current.data as PublicAssistantConfigRecord | null,
          expiresAt: Date.now() + 30_000,
        });
      }
      return current as { data: PublicAssistantConfigRecord | null; error?: unknown };
    }

    const fallback = await supabase
      .from("profiles")
      .select("brand_color, allowed_domains")
      .eq("assistant_id", assistantId)
      .maybeSingle();

    if (!fallback.error) {
      configCache.set(assistantId, {
        data: fallback.data as PublicAssistantConfigRecord | null,
        expiresAt: Date.now() + 30_000,
      });
    }
    return fallback as { data: PublicAssistantConfigRecord | null; error?: unknown };
  },
  checkAssistantConfigRateLimit,
);

export const GET = handlers.GET;
export const OPTIONS = handlers.OPTIONS;
