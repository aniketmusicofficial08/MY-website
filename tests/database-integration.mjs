// REAL local Supabase Auth + PostgREST + PostgreSQL; external provider captured in-process.
// Requires `npx supabase start` with this repo's migrations. Refuses arbitrary target URLs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

const config = readFileSync("supabase/config.toml", "utf8");
assert.match(config, /project_id = "aniket-security-local"/);
let local;
try {
  local = JSON.parse(execFileSync(process.execPath, ["node_modules/supabase/dist/supabase.js", "status", "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
} catch {
  console.error("BLOCKED: local Supabase stack unavailable. Run npx supabase start with Docker Desktop, then npm run test:database.");
  process.exit(2);
}
function localOnly(url) {
  const parsed = new URL(url);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname), "Refusing non-loopback target");
  return url;
}
localOnly(local.API_URL); localOnly(local.DB_URL);
assert.ok(local.SERVICE_ROLE_KEY && local.ANON_KEY, "Local CLI credentials unavailable");
const sql = new pg.Pool({ connectionString: local.DB_URL, max: 12 });
const realFetch = globalThis.fetch;
const messages = new Map();
let providerCalls = 0;
globalThis.fetch = async (url, init) => {
  if (String(url) === "https://api.resend.com/emails") {
    providerCalls++;
    const key = init.headers["Idempotency-Key"];
    const prior = messages.get(key);
    if (prior) assert.equal(prior, init.body, "Provider retry changed payload");
    messages.set(key, init.body);
    return Response.json({ id: `capture-${key}` });
  }
  localOnly(String(url instanceof Request ? url.url : url));
  return realFetch(url, init);
};
const service = createClient(local.API_URL, local.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const publicClient = createClient(local.API_URL, local.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const runId = crypto.randomUUID();
const date = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const requiredMigration = "20260905135934";
async function guard() {
  localOnly(local.API_URL); localOnly(local.DB_URL);
  const { rows } = await sql.query("select exists(select 1 from supabase_migrations.schema_migrations where version=$1) as applied", [requiredMigration]);
  assert.equal(rows[0].applied, true, "Security migration is not applied to the disposable stack");
}
async function rpc(name, args, client = service) {
  await guard();
  const result = await client.rpc(name, args);
  if (client === service) assert.equal(result.error, null, `${name} returned a database error`);
  return result;
}
const rows = (await sql.query("select (select count(*) from public.booking_enquiries)::int enquiries, (select count(*) from public.admin_users)::int admins, (select count(*) from public.calendar_blocks)::int blocks, (select count(*) from auth.users)::int users, (select count(*) from public.feedback)::int feedback, (select count(*) from public.booking_reservations)::int reservations")).rows[0];
assert.deepEqual(rows, { enquiries: 0, admins: 0, blocks: 0, users: 0, feedback: 0, reservations: 0 }, "Requires a fresh disposable stack; existing records will not be removed");
await guard();
const password = crypto.randomUUID() + "aA!";
async function user(label) {
  await guard();
  const email = `${label}-${runId}@example.invalid`;
  const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(error, null);
  const client = createClient(local.API_URL, local.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const login = await client.auth.signInWithPassword({ email, password });
  assert.equal(login.error, null);
  return { id: data.user.id, token: login.data.session.access_token, client };
}
try {
  const owner = await user("admin"), member = await user("member");
  await guard(); await service.from("admin_users").insert({ user_id: owner.id, role: "admin", active: true }).throwOnError();
  // Supplying the owner email during signup cannot enroll an admin.
  await guard();
  const forged = await service.auth.admin.createUser({ email: "aniketmusicofficial08@gmail.com", password, email_confirm: false });
  assert.equal(forged.error, null);
  assert.equal((await service.from("admin_users").select("user_id").eq("user_id", forged.data.user.id)).data.length, 0);

  globalThis.__ENV__ = { APP_ENV: "development", SUPABASE_URL: local.API_URL,
    SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY, TURNSTILE_MODE: "disabled", ABUSE_HMAC_KEY: "x".repeat(32),
    ADMIN_ALLOWED_ORIGINS: "http://127.0.0.1:4187", RESEND_API_KEY: "local-capture", BOOKING_FROM_EMAIL: "capture@example.invalid" };
  globalThis.__STUB_CLIENT__ = service; // Real SDK client: requests go to loopback Auth/DB.
  const enquiryHandler = (await import("./.build/create-enquiry.handler.ts")).handler;
  const adminHandler = (await import("./.build/admin-booking.handler.ts")).handler;
  async function call(handler, body, key = crypto.randomUUID(), token) {
    await guard();
    const headers = { "Content-Type": "application/json", "Idempotency-Key": key };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await handler(new Request(`${local.API_URL}/local-handler`, { method: "POST", headers, body: JSON.stringify(body) }));
    return { status: response.status, body: await response.json() };
  }
  const payload = (day, email = `${crypto.randomUUID()}@example.invalid`) => ({ name: "Synthetic integration", phone: "9876543210", email,
    eventType: "Weddings", eventDate: day, location: "Disposable local venue", message: "Synthetic integration data" });
  const aPayload = payload(date(30)); const key = crypto.randomUUID();
  const duplicates = await Promise.all([call(enquiryHandler, aPayload, key), call(enquiryHandler, aPayload, key)]);
  assert.ok(duplicates.every((value) => value.status === 200));
  const id = duplicates[0].body.enquiryId;
  assert.equal(duplicates[1].body.enquiryId, id);
  assert.equal((await service.from("booking_enquiries").select("status").eq("id", id).single()).data.status, "pending");
  assert.equal(messages.size, 1);
  assert.equal((await call(enquiryHandler, { ...aPayload, message: "changed" }, key)).status, 409);
  // Same contact can deliberately submit a new enquiry with a NEW request ID.
  const other = await call(enquiryHandler, aPayload); assert.equal(other.status, 200); assert.notEqual(other.body.enquiryId, id);
  for (const client of [publicClient, member.client]) {
    const list = await client.from("booking_enquiries").select("*");
    assert.ok(list.error || list.data.length === 0);
    for (const name of ["approve_booking", "deny_booking"]) {
      assert.ok((await rpc(name, { p_enquiry_id: id, p_admin_id: owner.id }, client)).error);
    }
    assert.ok((await rpc("block_date", { p_date: date(50), p_reason: "Test", p_admin_id: owner.id }, client)).error);
  }
  assert.equal((await call(adminHandler, { action: "approve", enquiryId: id }, undefined, member.token)).status, 403);
  assert.equal((await call(adminHandler, { action: "approve", enquiryId: id })).status, 401);
  const approvals = await Promise.all([id, other.body.enquiryId].map((enquiryId) => call(adminHandler, { action: "approve", enquiryId }, undefined, owner.token)));
  assert.equal(approvals.filter((value) => value.status === 200).length, 1);
  assert.equal((await service.from("booking_reservations").select("id").eq("reserved_date", date(30)).eq("active", true)).data.length, 1);
  const approved = approvals[0].status === 200 ? id : other.body.enquiryId;
  const emailCount = messages.size;
  await Promise.all(Array.from({ length: 2 }, () => call(adminHandler, { action: "retry_approval_email", enquiryId: approved }, undefined, owner.token)));
  assert.equal(messages.size, emailCount);

  const raceEnquiry = await call(enquiryHandler, payload(date(40)));
  const race = await Promise.all([
    rpc("approve_booking", { p_admin_id: owner.id, p_enquiry_id: raceEnquiry.body.enquiryId }),
    rpc("block_date", { p_admin_id: owner.id, p_date: date(40), p_reason: "Test" }),
  ]);
  assert.equal(race.filter((value) => value.data.ok).length, 1);
  const conflict = await sql.query("select (select count(*) from public.booking_reservations where active and reserved_date=$1)+(select count(*) from public.calendar_blocks where active and blocked_date=$1) as n", [date(40)]);
  assert.equal(Number(conflict.rows[0].n), 1);
  const denied = await call(enquiryHandler, payload(date(60)));
  const denyKey = crypto.randomUUID();
  for (let i=0;i<2;i++) assert.equal((await call(adminHandler, { action: "deny", enquiryId: denied.body.enquiryId }, denyKey, owner.token)).status, 200);
  assert.equal((await call(adminHandler, { action: "approve", enquiryId: denied.body.enquiryId }, undefined, owner.token)).status, 409);

  // Separate clients, atomic shared limit; real clock reset without waiting an hour.
  const identity = "a".repeat(64);
  const secondInstance = createClient(local.API_URL, local.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const limited = await Promise.all(Array.from({length:20}, (_,i) => rpc("consume_request_limit", { p_scope: "enquiry", p_identity: identity }, i%2 ? service : secondInstance)));
  assert.equal(limited.filter((value) => value.data.allowed).length, 5);
  await guard(); await sql.query("update private.request_limits set window_start=now()-interval '61 minutes' where identity=$1",[identity]);
  assert.equal((await rpc("consume_request_limit", { p_scope: "enquiry", p_identity: identity })).data.allowed, true);
  assert.equal((await rpc("consume_request_limit", { p_scope: "enquiry", p_identity: "b".repeat(64) })).data.allowed, true);
  const final = (await sql.query("select (select count(*) from public.booking_enquiries)::int enquiries, (select count(*) from public.booking_reservations)::int reservations, (select count(*) from public.calendar_blocks)::int blocks")).rows[0];
  console.log(JSON.stringify({ result: "PASS", scope: "local Supabase Auth/PostgREST/PostgreSQL with in-process real handlers; external email captured", rows: final,
    localProviderCalls: providerCalls, capturedUniqueEmails: messages.size, productionWrites: 0, externalEmails: 0, runId }, null, 2));
  console.log("Synthetic rows remain ONLY in the disposable local stack. Reset that stack explicitly before rerunning.");
} finally { await sql.end(); globalThis.fetch = realFetch; }
