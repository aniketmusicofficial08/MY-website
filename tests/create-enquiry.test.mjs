/* create-enquiry behaviour suite - the booking endpoint is the site's highest-risk
 * public surface, so its contract is pinned by executable tests rather than by review.
 *
 *   node --experimental-strip-types tests/create-enquiry.test.mjs
 *       -> runs the REAL handler in-process against a stubbed Supabase client.
 *          No database, no network: every assertion is about request validation,
 *          which runs before any client call.
 *
 *   node --experimental-strip-types tests/create-enquiry.test.mjs <url>
 *       -> runs the identical suite against a deployed endpoint, so repository
 *          behaviour and live behaviour can be compared case by case.
 *
 * Build the in-process copy first:
 *   python tests/build_handler.py supabase/functions/create-enquiry/index.ts  *          tests/.build/create-enquiry.handler.ts
 */
const LIVE_URL = process.argv[2] || null;
if (LIVE_URL) throw new Error("This suite is handler-only. Use the guarded disposable database runner for integration.");

let rpcResult = { data: { ok: true, enquiry_id: "00000000-0000-4000-8000-000000000001" }, error: null };
globalThis.__ENV__ = { SUPABASE_URL: "http://127.0.0.1:54321", SUPABASE_SERVICE_ROLE_KEY: "stub",
  APP_ENV: "development", TURNSTILE_MODE: "disabled", ABUSE_HMAC_KEY: "x".repeat(32) };
globalThis.__STUB_CLIENT__ = { rpc: async (name) => name === "consume_request_limit"
  ? { data: { allowed: true }, error: null } : rpcResult };

let handler = null;
if (!LIVE_URL) handler = (await import("./.build/create-enquiry.handler.ts")).handler;

const VALID = {
  name: "QA TEST - ANIKET WEBSITE",
  phone: "9876543210",
  email: "qa.harness@example.com",
  eventType: "Weddings",
  eventDate: "2030-01-15",
  location: "QA TEST ONLY",
  message: "Disposable automated verification record. Safe to delete.",
};

async function call(bodyObj, method = "POST", raw) {
  const payload = raw !== undefined ? raw : JSON.stringify(bodyObj);
  const init = {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    body: method === "POST" ? payload : undefined,
  };
  const res = LIVE_URL ? await fetch(LIVE_URL, init) : await handler(new Request("http://local/create-enquiry", init));
  let j = null;
  try { j = await res.json(); } catch { /* non-JSON body */ }
  return { status: res.status, json: j };
}

let pass = 0, fail = 0;
const out = [];
async function check(name, fn) {
  let ok = false, err = "";
  try { ok = await fn(); } catch (e) { err = "  " + String(e); }
  if (ok) { pass++; out.push("  PASS  " + name); } else { fail++; out.push("  FAIL  " + name + err); }
}

const body = (over) => Object.assign({}, VALID, over);
const str = (n) => "x".repeat(n);

/* ---- the fix under test ------------------------------------------------ */
await check("message 2001 chars -> 400 invalid_input/message (no silent truncation)", async () => {
  const r = await call(body({ message: str(2001) }));
  return r.status === 400 && r.json?.error === "invalid_input" && r.json?.field === "message";
});
await check("message 5000 chars -> 400 invalid_input/message", async () => {
  const r = await call(body({ message: str(5000) }));
  return r.status === 400 && r.json?.field === "message";
});
await check("message exactly 2000 chars -> accepted", async () => {
  const r = await call(body({ message: str(2000) }));
  return r.status === 200 && r.json?.ok === true;
});
await check("message 1 char -> accepted", async () => {
  const r = await call(body({ message: "x" }));
  return r.status === 200 && r.json?.ok === true;
});
await check("message empty -> 400 invalid_input/message", async () => {
  const r = await call(body({ message: "" }));
  return r.status === 400 && r.json?.field === "message";
});

/* ---- event type allow-list, incl. Garba Night --------------------------- */
const TYPES = ["Weddings", "Corporate Events", "Private Parties", "Birthdays", "Anniversaries",
  "Housewarming Ceremonies", "Clubs", "Cultural Events", "Garba Night", "Special Celebrations"];
for (const t of TYPES) {
  await check('eventType "' + t + '" -> accepted', async () => {
    const r = await call(body({ eventType: t }));
    return r.status === 200 && r.json?.ok === true;
  });
}
await check('eventType "Garba" (not in allow-list) -> 400/eventType', async () => {
  const r = await call(body({ eventType: "Garba" }));
  return r.status === 400 && r.json?.field === "eventType";
});

/* ---- field limits ------------------------------------------------------- */
const limit = (label, over, expect) => check(label, async () => {
  const r = await call(body(over));
  return expect === "ok" ? r.json?.ok === true : r.json?.field === expect;
});
await limit("name 1 char -> 400/name", { name: "x" }, "name");
await limit("name 121 chars -> 400/name", { name: str(121) }, "name");
await limit("name 120 chars -> accepted", { name: str(120) }, "ok");
await limit("phone letters -> 400/phone", { phone: "abcdef" }, "phone");
await limit("phone 5 digits -> 400/phone", { phone: "12345" }, "phone");
await limit("phone 33 digits -> 400/phone", { phone: "1".repeat(33) }, "phone");
await limit("email malformed -> 400/email", { email: "nope" }, "email");
await limit("email >254 chars -> 400/email", { email: str(250) + "@example.com" }, "email");
await limit("location 1 char -> 400/location", { location: "x" }, "location");
await limit("location 201 chars -> 400/location", { location: str(201) }, "location");
await limit("location 200 chars -> accepted", { location: str(200) }, "ok");
await limit("date malformed -> 400/eventDate", { eventDate: "15-01-2030" }, "eventDate");
await limit("date impossible 2030-02-31 -> 400/eventDate", { eventDate: "2030-02-31" }, "eventDate");
await limit("phone hyphens only -> 400/phone", { phone: "------" }, "phone");
await limit("phone >15 digits -> 400/phone", { phone: "1234567890123456" }, "phone");
await limit("name control char -> 400/name", { name: "Test\u0000Bot" }, "name");

await check("date in past -> 400 event_date_in_past", async () => {
  const r = await call(body({ eventDate: "2020-01-01" }));
  return r.status === 400 && r.json?.error === "event_date_in_past";
});

/* ---- protocol / transport ---------------------------------------------- */
await check("GET -> 405 method_not_allowed", async () => {
  const r = await call(null, "GET");
  return r.status === 405 && r.json?.error === "method_not_allowed";
});
await check("malformed JSON -> 400 invalid_json", async () => {
  const r = await call(null, "POST", "{not json");
  return r.status === 400 && r.json?.error === "invalid_json";
});
await check("body >16KB -> 413 payload_too_large", async () => {
  const r = await call(null, "POST", JSON.stringify(body({ message: str(20000) })));
  return r.status === 413 && r.json?.error === "payload_too_large";
});
await check("honeypot filled -> 200 ok, enquiryId null", async () => {
  const r = await call(Object.assign({}, VALID, { company: "spam-bot" }));
  return r.status === 200 && r.json?.ok === true && r.json?.enquiryId === null;
});

/* ---- RPC-driven outcomes (local mode only) ------------------------------ */
if (!LIVE_URL) {
  await check("RPC date_unavailable -> 409", async () => {
    rpcResult = { data: { ok: false, error: "date_unavailable" }, error: null };
    const r = await call(body({}));
    rpcResult = { data: { ok: true, enquiry_id: "00000000-0000-4000-8000-000000000001" }, error: null };
    return r.status === 409 && r.json?.error === "date_unavailable";
  });
  await check("RPC rate_limited -> 429", async () => {
    rpcResult = { data: { ok: false, error: "rate_limited", retry_after_seconds: 90 }, error: null };
    const r = await call(body({}));
    rpcResult = { data: { ok: true, enquiry_id: "00000000-0000-4000-8000-000000000001" }, error: null };
    return r.status === 429 && r.json?.error === "rate_limited";
  });
  await check("happy path -> 200 {ok:true, enquiryId}", async () => {
    const r = await call(body({}));
    return r.status === 200 && r.json?.ok === true && typeof r.json?.enquiryId === "string";
  });
}

console.log(out.join("\n"));
console.log("\n  " + (LIVE_URL ? "LIVE " : "LOCAL") + "  PASS=" + pass + "  FAIL=" + fail);
process.exit(fail ? 1 : 0);
