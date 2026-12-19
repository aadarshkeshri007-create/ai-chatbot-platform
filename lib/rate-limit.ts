import { createHash } from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/**
 * Server-only rate limiting utility for SupportAI public endpoints.
 *
 * Scopes limits by (tenant/identifier, client_ip) to ensure multi-tenant isolation.
 * Connects to Upstash Redis using UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.
 *
 * This module must never be imported in client components.
 */

export type RateLimitResult =
  | { status: "allowed" }
  | { status: "rate_limited"; retryAfter?: number }
  | { status: "service_unavailable" };

let redisInstance: Redis | null = null;
let publicChatLimiterInstance: Ratelimit | null = null;
let handoffPollLimiterInstance: Ratelimit | null = null;
let handoffPollIpLimiterInstance: Ratelimit | null = null;
let loginEmailIpLimiterInstance: Ratelimit | null = null;
let loginIpLimiterInstance: Ratelimit | null = null;
let assistantConfigLimiterInstance: Ratelimit | null = null;

type MemoryRateLimitEntry = {
  timestamps: number[];
};
const inMemoryLoginStore = new Map<string, MemoryRateLimitEntry>();
const REDIS_TIMEOUT_MS = 1200;
const REDIS_CIRCUIT_COOLDOWN_MS = 60_000;
let redisCircuitOpenUntil = 0;

function isRedisCircuitOpen(): boolean {
  return Date.now() < redisCircuitOpenUntil;
}

function tripRedisCircuit(context: string): void {
  const wasClosed = !isRedisCircuitOpen();
  redisCircuitOpenUntil = Date.now() + REDIS_CIRCUIT_COOLDOWN_MS;
  if (wasClosed) {
    console.warn(`[rate-limit] Redis unreachable (${context}); pausing retries for ${REDIS_CIRCUIT_COOLDOWN_MS / 1000}s`);
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("REDIS_TIMEOUT")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function allowInMemoryDevFallback(): boolean {
  return process.env.NODE_ENV === "development";
}

export function resetInMemoryRateLimits(): void {
  inMemoryLoginStore.clear();
  redisCircuitOpenUntil = 0;
}

function checkInMemoryLimit(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  let entry = inMemoryLoginStore.get(key);
  if (!entry) {
    entry = { timestamps: [] };
    inMemoryLoginStore.set(key, entry);
  }
  entry.timestamps = entry.timestamps.filter((t) => t > cutoff);
  if (entry.timestamps.length >= limit) {
    const oldest = entry.timestamps[0];
    const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, retryAfter };
  }
  entry.timestamps.push(now);

  if (inMemoryLoginStore.size > 10000) {
    for (const [k, v] of inMemoryLoginStore.entries()) {
      v.timestamps = v.timestamps.filter((t) => t > cutoff);
      if (v.timestamps.length === 0) inMemoryLoginStore.delete(k);
    }
  }

  return { allowed: true };
}

function isValidIp(ip: string): boolean {
  // IPv4 check: 4 octets separated by dots, 0-255 each, no leading zeroes
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (ipv4Match) {
    for (let i = 1; i <= 4; i++) {
      const num = Number(ipv4Match[i]);
      if (num < 0 || num > 255) return false;
      if (ipv4Match[i].length > 1 && ipv4Match[i].startsWith("0")) return false;
    }
    return true;
  }

  // IPv6 check: valid hex colons, optional double colon
  if (ip.includes(":") && /^[0-9a-f:]{2,39}$/i.test(ip)) {
    const colons = ip.split(":").length - 1;
    if (colons >= 2 && colons <= 7) return true;
    if (ip === "::1" || ip === "::") return true;
  }

  return false;
}

export function normalizeIp(ip: string): string | null {
  let cleaned = ip.trim().toLowerCase();

  // Strip IPv4 port if formatted as 192.0.2.1:1234
  if (/^(\d{1,3}\.){3}\d{1,3}:\d+$/.test(cleaned)) {
    cleaned = cleaned.split(":")[0];
  }

  // Strip bracketed IPv6 port if formatted as [2001:db8::1]:1234
  if (cleaned.startsWith("[") && cleaned.includes("]:")) {
    cleaned = cleaned.substring(1, cleaned.indexOf("]:"));
  }

  // Strip brackets without port if formatted as [2001:db8::1]
  if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
    cleaned = cleaned.substring(1, cleaned.length - 1);
  }

  return isValidIp(cleaned) ? cleaned : null;
}

/**
 * Extracts and normalizes the client IP address.
 *
 * Header Precedence:
 * 1. x-vercel-forwarded-for: trusted, populated and sanitized by Vercel edge proxy.
 * 2. cf-connecting-ip: Cloudflare connecting IP when behind Cloudflare.
 * 3. x-real-ip: standard reverse-proxy single client IP.
 * 4. x-forwarded-for: standard proxy chain (first entry).
 *
 * If no valid IP header exists, derives a deterministic pseudo-client bucket
 * from request metadata (Client Hints / User-Agent / Language) so that distinct
 * visitors are not placed into a single shared "no-ip-header" rate-limit bucket.
 */
export function getClientIp(request: Request): string {
  const isVercel = Boolean(process.env.VERCEL);
  const candidateHeaders = isVercel
    ? [
        request.headers.get("x-vercel-forwarded-for"),
        request.headers.get("x-real-ip"),
        request.headers.get("x-forwarded-for"),
      ]
    : [
        request.headers.get("x-vercel-forwarded-for"),
        request.headers.get("cf-connecting-ip"),
        request.headers.get("x-real-ip"),
        request.headers.get("x-forwarded-for"),
      ];

  for (const header of candidateHeaders) {
    if (!header) continue;
    const first = header.split(",")[0]?.trim();
    if (!first) continue;
    const normalized = normalizeIp(first);
    if (normalized) return normalized;
  }

  // Fallback: derive pseudo-client bucket from request headers to prevent
  // placing all visitors without IP headers into one shared bucket.
  const ua = request.headers.get("user-agent") || "";
  const lang = request.headers.get("accept-language") || "";
  const secChUa = request.headers.get("sec-ch-ua") || "";

  if (ua || lang || secChUa) {
    const fingerprint = createHash("sha256")
      .update(`${ua}|${lang}|${secChUa}`)
      .digest("hex")
      .slice(0, 16);
    return `client-fp:${fingerprint}`;
  }

  return "no-ip-header";
}

function getRedis(): Redis | null {
  if (redisInstance) return redisInstance;

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    return null;
  }

  redisInstance = new Redis({ url, token });
  return redisInstance;
}

/**
 * Initializes and returns a cached Ratelimit instance for public chat.
 */
function getPublicChatLimiter(): Ratelimit | null {
  if (publicChatLimiterInstance) return publicChatLimiterInstance;

  const redis = getRedis();
  if (!redis) return null;

  publicChatLimiterInstance = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "10 s"),
    prefix: "supportai:ratelimit:public_chat",
  });

  return publicChatLimiterInstance;
}

/**
 * Evaluates the public chat rate limit for a specific assistant and client IP.
 * Fails closed if Redis is unavailable or unconfigured.
 */
export async function checkPublicChatRateLimit(
  request: Request,
  assistantId: string,
  correlationId?: string,
): Promise<RateLimitResult> {
  const limiter = getPublicChatLimiter();
  if (!limiter) {
    return { status: "service_unavailable" };
  }

  const clientIp = getClientIp(request);
  const identifier = `${assistantId}:${clientIp}`;

  const devFallback = (): RateLimitResult => {
    if (!allowInMemoryDevFallback()) return { status: "service_unavailable" };
    const check = checkInMemoryLimit(`public_chat:${identifier}`, 10, 10_000);
    return check.allowed
      ? { status: "allowed" }
      : { status: "rate_limited", retryAfter: check.retryAfter ?? 10 };
  };

  if (isRedisCircuitOpen()) {
    return devFallback();
  }

  try {
    const result = await withTimeout(limiter.limit(identifier), REDIS_TIMEOUT_MS);

    if (result.success) {
      return { status: "allowed" };
    }

    const retryAfter = result.reset
      ? Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))
      : undefined;

    return { status: "rate_limited", retryAfter };
  } catch {
    tripRedisCircuit("public-chat");
    console.error("[public-chat]", {
      stage: "rate-limit",
      category: "backend-failure",
      code: "RATE_LIMIT_CHECK_FAILED",
      correlationId: correlationId ?? "unknown",
    });
    return devFallback();
  }
}

/**
 * Evaluates rate limit for public handoff status polling.
 * Normal visitors poll every 15 seconds (4 requests/minute).
 * Protects against aggressive looping and brute-forcing while avoiding
 * false positives for legitimate long-running polling sessions.
 */
export async function checkHandoffPollRateLimit(
  request: Request,
  handoffId: string,
): Promise<RateLimitResult> {
  const redis = getRedis();
  if (!redis) {
    return { status: "service_unavailable" };
  }

  if (!handoffPollLimiterInstance) {
    handoffPollLimiterInstance = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(15, "60 s"),
      prefix: "supportai:ratelimit:handoff_poll_session",
    });
  }

  if (!handoffPollIpLimiterInstance) {
    handoffPollIpLimiterInstance = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(30, "60 s"),
      prefix: "supportai:ratelimit:handoff_poll_ip",
    });
  }

  const clientIp = getClientIp(request);
  const sessionIdentifier = `${handoffId}:${clientIp}`;

  const devFallback = (): RateLimitResult => {
    if (!allowInMemoryDevFallback()) return { status: "service_unavailable" };
    const sessionCheck = checkInMemoryLimit(`handoff_poll_session:${sessionIdentifier}`, 15, 60_000);
    const ipCheck = checkInMemoryLimit(`handoff_poll_ip:${clientIp}`, 30, 60_000);
    if (sessionCheck.allowed && ipCheck.allowed) return { status: "allowed" };
    const retryAfter = Math.max(sessionCheck.retryAfter ?? 0, ipCheck.retryAfter ?? 0) || 15;
    return { status: "rate_limited", retryAfter };
  };

  if (isRedisCircuitOpen()) {
    return devFallback();
  }

  try {
    const [sessionResult, ipResult] = await withTimeout(
      Promise.all([
        handoffPollLimiterInstance.limit(sessionIdentifier),
        handoffPollIpLimiterInstance.limit(clientIp),
      ]),
      REDIS_TIMEOUT_MS,
    );

    if (sessionResult.success && ipResult.success) {
      return { status: "allowed" };
    }

    const earliestReset = Math.max(sessionResult.reset ?? 0, ipResult.reset ?? 0);
    const retryAfter = earliestReset > 0
      ? Math.max(1, Math.ceil((earliestReset - Date.now()) / 1000))
      : 15;

    return { status: "rate_limited", retryAfter };
  } catch {
    tripRedisCircuit("handoff-poll");
    console.error("[public-handoff] poll-rate-limit-check-failed");
    return devFallback();
  }
}

/**
 * Evaluates rate limit for authentication login attempts.
 * Uses normalized email and client IP to isolate targeted brute-force
 * attacks without locking out unrelated users sharing a proxy IP.
 */
export async function checkLoginRateLimit(
  request: Request,
  email: string,
): Promise<RateLimitResult> {
  const clientIp = getClientIp(request);
  const normalizedEmail = email.trim().toLowerCase();
  const emailHash = createHash("sha256").update(normalizedEmail).digest("hex").slice(0, 16);
  const emailIpIdentifier = `${emailHash}:${clientIp}`;

  const redis = getRedis();
  if (!redis) {
    // When Redis is unconfigured (local dev / standalone), enforce rate limiting
    // via in-memory sliding window to prevent brute-force attacks.
    const emailIpCheck = checkInMemoryLimit(`login_email_ip:${emailIpIdentifier}`, 5, 60_000);
    const ipCheck = checkInMemoryLimit(`login_ip:${clientIp}`, 30, 60_000);
    if (!emailIpCheck.allowed || !ipCheck.allowed) {
      const retryAfter = Math.max(emailIpCheck.retryAfter ?? 0, ipCheck.retryAfter ?? 0) || 30;
      return { status: "rate_limited", retryAfter };
    }
    return { status: "allowed" };
  }

  if (!loginEmailIpLimiterInstance) {
    loginEmailIpLimiterInstance = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(5, "60 s"),
      prefix: "supportai:ratelimit:login_email_ip",
    });
  }

  if (!loginIpLimiterInstance) {
    loginIpLimiterInstance = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(30, "60 s"),
      prefix: "supportai:ratelimit:login_ip",
    });
  }

  const memoryFallback = (): RateLimitResult => {
    const emailIpCheck = checkInMemoryLimit(`login_email_ip:${emailIpIdentifier}`, 5, 60_000);
    const ipCheck = checkInMemoryLimit(`login_ip:${clientIp}`, 30, 60_000);
    if (!emailIpCheck.allowed || !ipCheck.allowed) {
      const retryAfter = Math.max(emailIpCheck.retryAfter ?? 0, ipCheck.retryAfter ?? 0) || 30;
      return { status: "rate_limited", retryAfter };
    }
    return { status: "allowed" };
  };

  if (isRedisCircuitOpen()) {
    return memoryFallback();
  }

  try {
    const [emailIpResult, ipResult] = await withTimeout(
      Promise.all([
        loginEmailIpLimiterInstance.limit(emailIpIdentifier),
        loginIpLimiterInstance.limit(clientIp),
      ]),
      REDIS_TIMEOUT_MS,
    );

    if (emailIpResult.success && ipResult.success) {
      return { status: "allowed" };
    }

    const earliestReset = Math.max(emailIpResult.reset ?? 0, ipResult.reset ?? 0);
    const retryAfter = earliestReset > 0
      ? Math.max(1, Math.ceil((earliestReset - Date.now()) / 1000))
      : 30;

    return { status: "rate_limited", retryAfter };
  } catch {
    tripRedisCircuit("auth-login");
    console.error("[auth-login] rate-limit-check-failed, falling back to in-memory protection");
    return memoryFallback();
  }
}

/**
 * Evaluates rate limit for public assistant configuration endpoint.
 * Protects against volumetric abuse before database lookup.
 */
export async function checkAssistantConfigRateLimit(
  request: Request,
  assistantId: string,
): Promise<RateLimitResult> {
  const redis = getRedis();
  if (!redis) {
    // If Redis is not configured, permit configuration read
    return { status: "allowed" };
  }

  if (!assistantConfigLimiterInstance) {
    assistantConfigLimiterInstance = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(60, "10 s"),
      prefix: "supportai:ratelimit:assistant_config",
    });
  }

  const clientIp = getClientIp(request);
  const identifier = `${assistantId}:${clientIp}`;

  try {
    const result = await assistantConfigLimiterInstance.limit(identifier);

    if (result.success) {
      return { status: "allowed" };
    }

    const retryAfter = result.reset
      ? Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))
      : 10;

    return { status: "rate_limited", retryAfter };
  } catch {
    console.error("[assistant-config] rate-limit-check-failed");
    return { status: "allowed" };
  }
}
