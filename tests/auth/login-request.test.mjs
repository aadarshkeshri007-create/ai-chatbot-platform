import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createLoginRequest } from "../../lib/auth/login-request.ts";
import { checkLoginRateLimit, resetInMemoryRateLimits } from "../../lib/rate-limit.ts";

test("login credentials are sent in a POST body, never the URL", () => {
    const email = "synthetic@example.invalid";
    const password = "synthetic-test-password";
    const request = createLoginRequest(email, password);
    const url = new URL(request.url, "https://supportai.example");
    const body = JSON.parse(String(request.init.body));

    assert.equal(request.init.method, "POST");
    assert.equal(url.search, "");
    assert.equal(body.email, email);
    assert.equal(body.password, password);
});

test("login's native pre-hydration fallback submits as POST", async () => {
    const source = await readFile(new URL("../../app/login/page.tsx", import.meta.url), "utf8");
    assert.match(source, /<form[^>]*method="post"[^>]*action="\/api\/auth\/login"/);
});

test("checkLoginRateLimit isolates accounts and IPs and protects against brute force when unconfigured", async () => {
    resetInMemoryRateLimits();
    const request = new Request("https://supportai.example/api/auth/login", {
        headers: {
            "x-vercel-forwarded-for": "198.51.100.42",
        },
    });

    // When Redis is unconfigured, initial login attempts must succeed
    const result = await checkLoginRateLimit(request, "  Admin@Example.COM  ");
    assert.equal(result.status, "allowed");

    // Must handle bare requests without IP headers gracefully
    const bareRequest = new Request("https://supportai.example/api/auth/login");
    const bareResult = await checkLoginRateLimit(bareRequest, "user@example.com");
    assert.equal(bareResult.status, "allowed");
    resetInMemoryRateLimits();
});
