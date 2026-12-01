// Executing real handlers with mocked Auth/DB/provider boundaries. NOT database integration.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { readJson, adminOrigins } from "./.build/_shared/http.ts";
import { verifyChallenge, throttle } from "./.build/_shared/abuse.ts";
import { sendEmail } from "./.build/_shared/email.ts";

const names = ["create-enquiry", "create-feedback", "admin-booking", "admin-calendar", "admin-feedback", "get-availability"];
const handlers = Object.fromEntries(await Promise.all(names.map(async (name) => [name, (await import(`./.build/${name}.handler.ts`)).handler])));
const uuid = "00000000-0000-4000-8000-000000000001";
const bodies = {
  "create-enquiry": { name: "Synthetic Test", phone: "9876543210", email: "handler@example.invalid", eventType: "Weddings", eventDate: "2030-01-15", location: "Test venue", message: "Synthetic only" },
  "create-feedback": { name: "Synthetic Test", email: "handler@example.invalid", rating: 5, message: "Synthetic only" },
  "admin-booking": { action: "approve", enquiryId: uuid },
  "admin-calendar": { action: "block", date: "2030-01-15", reason: "Holiday" },
  "admin-feedback": { action: "approve", feedbackId: uuid },
};
let calls;
let admin;
let rpcFailure;
let limited;
let row;
const providerFetch = async () => { throw new Error("Unexpected network call in handler suite"); };

beforeEach(() => {
  calls = []; admin = true; rpcFailure = false; limited = false;
  row = { id: uuid, name: "Synthetic", email: "customer@example.invalid", event_type: "Weddings", event_date: "2030-01-15", location: "Test", status: "approved" };
  globalThis.fetch = providerFetch;
  globalThis.__ENV__ = {
    APP_ENV: "development", SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_SERVICE_ROLE_KEY: "stub",
    ADMIN_ALLOWED_ORIGINS: "http://localhost:4176,https://admin.example.invalid", TURNSTILE_MODE: "disabled", ABUSE_HMAC_KEY: "x".repeat(32),
  };
  globalThis.__STUB_CLIENT__ = {
    auth: { getUser: async (token) => { calls.push(["getUser", token]); return { data: { user: token === "valid" ? { id: uuid } : null }, error: null }; } },
    from(table) {
      const query = { select() { return query; }, eq() { return query; },
        async maybeSingle() { calls.push(["select", table]); return { data: table === "admin_users" ? (admin ? { user_id: uuid } : null) : row, error: null }; },
        then(resolve) { return Promise.resolve({ count: 1, error: null }).then(resolve); } };
      return query;
    },
    async rpc(name, args) {
      calls.push([name, args]);
      if (rpcFailure) return { data: null, error: { message: "private database diagnostic" } };
      if (name === "consume_request_limit") return { data: { allowed: !limited, retry_after: 42 }, error: null };
      if (name === "get_availability") return { data: [{ day: "2030-01-15", status: "blocked", email: "must-not-leak" }], error: null };
      return { data: { ok: true, enquiry_id: uuid, feedback_id: uuid, reservation_id: uuid, ...row }, error: null };
    },
  };
});

function request(name, { method = "POST", body = bodies[name], raw, type = "application/json", origin, token = "valid", key = uuid, extra = {} } = {}) {
  const headers = { ...extra };
  if (type !== null) headers["Content-Type"] = type;
  if (origin !== undefined) headers.Origin = origin;
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  if (key !== null) headers["Idempotency-Key"] = key;
  return new Request(`http://127.0.0.1/${name}?from=2030-01-15&to=2030-01-15`, {
    method, headers, ...(["GET", "OPTIONS", "HEAD"].includes(method) ? {} : { body: raw ?? JSON.stringify(body) }),
  });
}

for (const name of names.filter((name) => name !== "get-availability")) {
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", null]) test(`${name}: rejects ${type ?? "missing"} media type`, async () => {
    const response = await handlers[name](request(name, { type }));
    assert.equal(response.status, 415);
    assert.equal(calls.filter(([call]) => !["getUser", "select"].includes(call)).length, 0);
  });
  test(`${name}: accepts JSON parameters and success contract`, async () => {
    const response = await handlers[name](request(name, { type: "Application/JSON; charset=utf-8" }));
    assert.equal(response.status, 200); assert.equal((await response.json()).ok, true);
    assert.equal(response.headers.get("cache-control"), "no-store");
  });
  for (const raw of ["{broken", "null", "[]", '"string"']) test(`${name}: rejects malformed/invalid object ${raw}`, async () => {
    assert.equal((await handlers[name](request(name, { raw }))).status, 400);
  });
  test(`${name}: byte cap rejects Unicode and lying Content-Length`, async () => {
    const response = await handlers[name](request(name, { raw: JSON.stringify({ message: "अ".repeat(6000) }), extra: { "Content-Length": "1" } }));
    assert.equal(response.status, 413);
  });
  test(`${name}: rejects privilege injection`, async () => {
    assert.equal((await handlers[name](request(name, { body: { ...bodies[name], status: "approved", adminId: uuid } }))).status, 400);
  });
  test(`${name}: direct handler is throttled`, async () => {
    limited = true;
    const response = await handlers[name](request(name));
    assert.equal(response.status, 429); assert.equal(response.headers.get("retry-after"), "42");
    assert.equal(calls.some(([call]) => ["create_enquiry_once", "create_feedback_once", "admin_mutation_once"].includes(call)), false);
  });
  test(`${name}: limiter outage cannot persist or report success`, async () => {
    rpcFailure = true;
    const response = await handlers[name](request(name));
    assert.equal(response.status, 503); assert.doesNotMatch(await response.text(), /private database/);
  });
  test(`${name}: missing idempotency key fails`, async () => {
    assert.equal((await handlers[name](request(name, { key: null }))).status, 400);
  });
}

for (const name of names) {
  test(`${name}: unauthenticated bodyless preflight has no side effects`, async () => {
    const response = await handlers[name](request(name, { method: "OPTIONS", type: null, token: null, origin: "http://localhost:4176" }));
    assert.equal(response.status, 204); assert.deepEqual(calls, []);
  });
  test(`${name}: unexpected method fails`, async () => {
    const response = await handlers[name](request(name, { method: "DELETE" }));
    assert.equal(response.status, 405); assert.match(response.headers.get("allow"), /OPTIONS/); assert.deepEqual(calls, []);
  });
}

for (const name of names.filter((name) => name.startsWith("admin-"))) {
  for (const token of [null, "invalid", "expired"]) test(`${name}: ${token} credential denied independently of Origin`, async () => {
    assert.equal((await handlers[name](request(name, { token }))).status, 401);
    assert.equal(calls.some(([call]) => call === "admin_mutation_once"), false);
  });
  test(`${name}: authenticated non-admin denied`, async () => {
    admin = false;
    assert.equal((await handlers[name](request(name))).status, 403);
  });
  for (const origin of ["null", "https://evil.example", "https://admin.example.invalid.evil.com", "http://admin.example.invalid", "https://admin.example.invalid:444", "http://localhost:4177"]) {
    test(`${name}: exact CORS rejects ${origin}`, async () => {
      for (const method of ["POST", "OPTIONS"]) {
        const response = await handlers[name](request(name, { origin, method }));
        assert.equal(response.status, 403); assert.equal(response.headers.get("access-control-allow-origin"), null);
        assert.equal(response.headers.get("vary"), "Origin");
      }
      assert.deepEqual(calls, []);
    });
  }
  test(`${name}: allowed Origin preserved on authentication error`, async () => {
    const response = await handlers[name](request(name, { origin: "https://admin.example.invalid", token: "invalid" }));
    assert.equal(response.status, 401); assert.equal(response.headers.get("access-control-allow-origin"), "https://admin.example.invalid");
  });
  test(`${name}: missing production config fails closed`, async () => {
    delete globalThis.__ENV__.ADMIN_ALLOWED_ORIGINS;
    assert.equal((await handlers[name](request(name))).status, 503); assert.deepEqual(calls, []);
  });
}

test("production origin config excludes development/wildcard/path/credentials", () => {
  globalThis.__ENV__.APP_ENV = "production";
  for (const origin of ["http://localhost:4176", "https://localhost", "*", "https://*.example.com", "https://example.com/path", "https://user:pass@example.com", "null", "https://example.com/"]) {
    globalThis.__ENV__.ADMIN_ALLOWED_ORIGINS = origin; assert.throws(adminOrigins);
  }
  globalThis.__ENV__.ADMIN_ALLOWED_ORIGINS = "https://example.com"; assert.deepEqual(adminOrigins(), ["https://example.com"]);
});
test("stream limit cancels before consuming the full body", async () => {
  let reads = 0, cancelled = false;
  const stream = new ReadableStream({ pull(controller) { reads++; controller.enqueue(new Uint8Array(8000)); }, cancel() { cancelled = true; } });
  await assert.rejects(readJson(new Request("http://local", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" })), { status: 413 });
  assert.ok(cancelled); assert.ok(reads <= 4);
});
test("availability GET needs no media type and projects out PII", async () => {
  const response = await handlers["get-availability"](request("get-availability", { method: "GET", type: null }));
  assert.equal(response.status, 200); assert.deepEqual((await response.json()).days, [{ date: "2030-01-15", status: "blocked" }]);
});
test("availability database failure is an error", async () => {
  rpcFailure = true;
  const response = await handlers["get-availability"](request("get-availability", { method: "GET", type: null }));
  assert.equal(response.status, 500); assert.doesNotMatch(await response.text(), /private database/);
});
test("feedback oversized message is rejected, not silently truncated", async () => {
  assert.equal((await handlers["create-feedback"](request("create-feedback", { body: { ...bodies["create-feedback"], message: "x".repeat(1201) } }))).status, 400);
});
test("admin calendar rejects impossible date and oversized reason", async () => {
  for (const body of [{ ...bodies["admin-calendar"], date: "2030-02-31" }, { ...bodies["admin-calendar"], reason: "x".repeat(201) }]) {
    assert.equal((await handlers["admin-calendar"](request("admin-calendar", { body }))).status, 400);
  }
});
test("Turnstile verifies action, hostname, age, rejection/replay; no production bypass", async () => {
  globalThis.__ENV__.APP_ENV = "production";
  globalThis.__ENV__.TURNSTILE_SECRET_KEY = "provider-test-stub";
  globalThis.__ENV__.TURNSTILE_HOSTNAMES = "site.example.invalid";
  const good = { success: true, action: "enquiry", hostname: "site.example.invalid", challenge_ts: new Date().toISOString() };
  for (const bad of [{ success: false }, { action: "feedback" }, { hostname: "evil.example" }, { challenge_ts: new Date(Date.now() - 301000).toISOString() }]) {
    globalThis.fetch = async () => Response.json({ ...good, ...bad });
    await assert.rejects(verifyChallenge("token", "enquiry"), { code: "challenge_failed" });
  }
  globalThis.fetch = async () => Response.json(good);
  await verifyChallenge("token", "enquiry");
  await assert.rejects(verifyChallenge("", "enquiry"), { code: "challenge_required" });
  globalThis.fetch = providerFetch;
  await assert.rejects(verifyChallenge("token", "enquiry"), { code: "challenge_unavailable" });
});
test("forwarded IP headers do not define limiter identity", async () => {
  await handlers["create-enquiry"](request("create-enquiry", { extra: { "X-Forwarded-For": "attacker-a" } }));
  await handlers["create-enquiry"](request("create-enquiry", { extra: { "X-Forwarded-For": "attacker-b" } }));
  const buckets = calls.filter(([name]) => name === "consume_request_limit").map(([, args]) => args.p_identity);
  assert.equal(buckets[0], buckets[1]); assert.match(buckets[0], /^[0-9a-f]{64}$/);
});
test("email uses DB-frozen payload/key; failed bookkeeping reports reconciliation", async () => {
  globalThis.__ENV__.RESEND_API_KEY = "provider-stub";
  globalThis.__ENV__.BOOKING_FROM_EMAIL = "sender@example.invalid";
  let sent = 0;
  globalThis.fetch = async (_url, init) => {
    sent++; assert.equal(init.headers["Idempotency-Key"], `booking/${uuid}/approval`);
    assert.equal(JSON.parse(init.body).to[0], "frozen@example.invalid");
    return Response.json({ id: "provider-id" });
  };
  const client = { rpc: async (name) => name === "claim_booking_email"
    ? { data: { claimed: true, claim: uuid, payload: { to: ["frozen@example.invalid"] } } }
    : { error: { message: "bookkeeping offline" } } };
  const result = await sendEmail(client, uuid, "approval", { to: ["new@example.invalid"], subject: "Test", html: "Test" });
  assert.equal(sent, 1); assert.equal(result.status, "reconciliation_required");
  for (const status of ["sent", "in_progress", "reconciliation_required"]) {
    const skipped = await sendEmail({ rpc: async () => ({ data: { claimed: false, status } }) }, uuid, "approval", {});
    assert.equal(skipped.status, status);
  }
  assert.equal(sent, 1);
});

test("enquiry persistence outage after admission returns no success and sends no email", async () => {
  const original = globalThis.__STUB_CLIENT__.rpc;
  globalThis.__STUB_CLIENT__.rpc = async (name, args) => name === "create_enquiry_once"
    ? { data: null, error: { message: "private diagnostic" } } : original(name, args);
  const response = await handlers["create-enquiry"](request("create-enquiry"));
  assert.equal(response.status, 500); assert.doesNotMatch(await response.text(), /private diagnostic/);
  assert.equal(calls.some(([name]) => name === "record_email_attempt"), false);
});
test("persisted enquiry remains success when notification is not configured", async () => {
  const response = await handlers["create-enquiry"](request("create-enquiry"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).emailStatus, "not_configured");
});
test("preflight rejects unsupported method and headers without auth or DB calls", async () => {
  for (const extra of [{ "Access-Control-Request-Method": "DELETE" }, { "Access-Control-Request-Headers": "x-unsafe" }]) {
    assert.ok([403, 405].includes((await handlers["admin-booking"](request("admin-booking", { method: "OPTIONS", extra }))).status));
  }
  assert.deepEqual(calls, []);
});

test("hardened input guards reject invalid phone digits, control chars, and bad ranges", async () => {
  const resHyphens = await handlers["create-enquiry"](request("create-enquiry", { body: { ...bodies["create-enquiry"], phone: "------" } }));
  assert.equal(resHyphens.status, 400);
  const resControl = await handlers["create-enquiry"](request("create-enquiry", { body: { ...bodies["create-enquiry"], name: "Bot\u0000Name" } }));
  assert.equal(resControl.status, 400);
  const resFb = await handlers["create-feedback"](request("create-feedback", { body: { ...bodies["create-feedback"], eventType: "Garba Night", phone: "------" } }));
  assert.equal(resFb.status, 400);
  const resFbGarba = await handlers["create-feedback"](request("create-feedback", { body: { ...bodies["create-feedback"], eventType: "Garba Night", phone: "+91 98765 43210" } }));
  assert.equal(resFbGarba.status, 200);
  const resAvail = await handlers["get-availability"](new Request("http://127.0.0.1/get-availability?from=1999-01-01&to=1999-02-01"));
  assert.equal(resAvail.status, 400);
});

test("DB rate_limited propagates HTTP 429 with Retry-After and retry validates stored email", async () => {
  const originalRpc = globalThis.__STUB_CLIENT__.rpc;
  globalThis.__STUB_CLIENT__.rpc = async (name, args) => name === "create_enquiry_once"
    ? { data: { ok: false, error: "rate_limited", retry_after_seconds: 120 }, error: null }
    : originalRpc(name, args);
  const rateRes = await handlers["create-enquiry"](request("create-enquiry"));
  assert.equal(rateRes.status, 429);
  assert.equal(rateRes.headers.get("Retry-After"), "120");
  assert.equal((await rateRes.json()).error, "rate_limited");

  row = { ...row, email: "not-an-email" };
  const retryRes = await handlers["admin-booking"](request("admin-booking", { body: { action: "retry_approval_email", enquiryId: uuid } }));
  assert.equal(retryRes.status, 400);
  assert.equal((await retryRes.json()).error, "invalid_email");
});
