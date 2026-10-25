import assert from "node:assert/strict";
import test from "node:test";

import { getClientIp, normalizeIp } from "./rate-limit.ts";

test("uses Vercel's trusted client IP header as highest precedence", () => {
  const request = new Request("https://support.example/api/public/chat", {
    headers: {
      "x-vercel-forwarded-for": "203.0.113.10, 198.51.100.4",
      "cf-connecting-ip": "198.51.100.99",
      "x-real-ip": "192.0.2.20",
      "x-forwarded-for": "192.0.2.30",
    },
  });

  assert.equal(getClientIp(request), "203.0.113.10");
});

test("falls back to Cloudflare cf-connecting-ip when Vercel header is absent", () => {
  const request = new Request("https://support.example/api/public/chat", {
    headers: {
      "cf-connecting-ip": "198.51.100.99",
      "x-real-ip": "192.0.2.20",
      "x-forwarded-for": "192.0.2.30",
    },
  });

  assert.equal(getClientIp(request), "198.51.100.99");
});

test("falls back to x-real-ip when Vercel and Cloudflare headers are absent", () => {
  const request = new Request("https://support.example/api/public/chat", {
    headers: {
      "x-real-ip": "192.0.2.20",
      "x-forwarded-for": "192.0.2.30, 10.0.0.1",
    },
  });

  assert.equal(getClientIp(request), "192.0.2.20");
});

test("falls back to first entry in x-forwarded-for chain when earlier headers are absent", () => {
  const request = new Request("https://support.example/api/public/chat", {
    headers: {
      "x-forwarded-for": "192.0.2.45, 10.0.0.1, 172.16.0.1",
    },
  });

  assert.equal(getClientIp(request), "192.0.2.45");
});

test("normalizes and strips ports from IPv4 and bracketed IPv6", () => {
  assert.equal(normalizeIp(" 192.0.2.1:8080 "), "192.0.2.1");
  assert.equal(normalizeIp("[2001:db8::1]:443"), "2001:db8::1");
  assert.equal(normalizeIp("[2001:db8::1]"), "2001:db8::1");
  assert.equal(normalizeIp("2001:db8::1"), "2001:db8::1");
});

test("rejects malformed IP values and falls through to next header", () => {
  assert.equal(normalizeIp("invalid.ip.string"), null);
  assert.equal(normalizeIp("999.999.999.999"), null);
  assert.equal(normalizeIp("192.168.01.1"), null); // leading zero rejected
  assert.equal(normalizeIp(""), null);

  const request = new Request("https://support.example/api/public/chat", {
    headers: {
      "x-vercel-forwarded-for": "malicious-injection-string",
      "x-real-ip": "198.51.100.55",
    },
  });

  assert.equal(getClientIp(request), "198.51.100.55");
});

test("missing IP headers derive distinct pseudo-client buckets to prevent shared pool collision", () => {
  const requestA = new Request("https://support.example/api/public/chat", {
    headers: {
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0",
      "accept-language": "en-US,en;q=0.9",
    },
  });

  const requestB = new Request("https://support.example/api/public/chat", {
    headers: {
      "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
      "accept-language": "fr-FR,fr;q=0.9",
    },
  });

  const ipA = getClientIp(requestA);
  const ipB = getClientIp(requestB);

  assert.match(ipA, /^client-fp:[0-9a-f]{16}$/);
  assert.match(ipB, /^client-fp:[0-9a-f]{16}$/);
  assert.notEqual(ipA, ipB, "Distinct clients without IP headers must not collide in the same rate limit bucket");
});

test("completely empty request without any headers returns predictable fallback", () => {
  const bareRequest = new Request("https://support.example/api/public/chat");
  assert.equal(getClientIp(bareRequest), "no-ip-header");
});

test("when running on Vercel, spoofable cf-connecting-ip is ignored", () => {
  process.env.VERCEL = "1";
  try {
    const request = new Request("https://support.example/api/public/chat", {
      headers: {
        "cf-connecting-ip": "198.51.100.99",
        "x-real-ip": "192.0.2.20",
      },
    });
    // On Vercel, x-real-ip is trusted if x-vercel-forwarded-for is missing, but cf-connecting-ip is rejected
    assert.equal(getClientIp(request), "192.0.2.20");
  } finally {
    delete process.env.VERCEL;
  }
});

test("checkLoginRateLimit throttles repeated attempts in fallback mode without locking out other accounts or IPs", async () => {
  const { checkLoginRateLimit, resetInMemoryRateLimits } = await import("./rate-limit.ts");
  resetInMemoryRateLimits();

  const ipA = "203.0.113.1";
  const ipB = "203.0.113.2";
  const victimEmail = "target@example.com";
  const otherEmail = "other@example.com";

  // Attacker makes 5 attempts from ipA against victimEmail
  for (let i = 0; i < 5; i++) {
    const req = new Request("https://support.example/api/auth/login", {
      headers: { "x-vercel-forwarded-for": ipA },
    });
    const res = await checkLoginRateLimit(req, victimEmail);
    assert.equal(res.status, "allowed", `attempt ${i + 1} should be allowed`);
  }

  // 6th attempt from ipA against victimEmail is throttled
  const req6 = new Request("https://support.example/api/auth/login", {
    headers: { "x-vercel-forwarded-for": ipA },
  });
  const res6 = await checkLoginRateLimit(req6, victimEmail);
  assert.equal(res6.status, "rate_limited", "6th attempt must be rate-limited");
  assert.equal(typeof (res6 as { retryAfter?: number }).retryAfter, "number");

  // Legitimate user on ipB attempting login for victimEmail is NOT locked out (no shared lockout DoS)
  const reqLegit = new Request("https://support.example/api/auth/login", {
    headers: { "x-vercel-forwarded-for": ipB },
  });
  const resLegit = await checkLoginRateLimit(reqLegit, victimEmail);
  assert.equal(resLegit.status, "allowed", "legitimate user on different IP must not be locked out");

  // User attempting otherEmail on ipA is still within the IP floor limit
  const reqOther = new Request("https://support.example/api/auth/login", {
    headers: { "x-vercel-forwarded-for": ipA },
  });
  const resOther = await checkLoginRateLimit(reqOther, otherEmail);
  assert.equal(resOther.status, "allowed", "different email on same IP is allowed until IP floor");

  resetInMemoryRateLimits();
});
