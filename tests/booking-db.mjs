// Isolated real-PostgreSQL regression checks; never accepts a database URL.
// Usage: node tests/booking-db.mjs <postgres-bin-directory> <temporary-pg-module-directory>
// Binaries and the pg client are supplied separately; project dependencies stay unchanged.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

assert(process.argv[2] && process.argv[3], "Supply PostgreSQL binaries and temporary pg module paths.");
const bin = resolve(process.argv[2]);
const { Client } = createRequire(import.meta.url)(resolve(process.argv[3]));
const root = fileURLToPath(new URL("../", import.meta.url));
const sandbox = mkdtempSync(join(tmpdir(), "aniket-booking-db-"));
const dataDir = join(sandbox, "data");
const suffix = process.platform === "win32" ? ".exe" : "";
const owner = "00000000-0000-4000-8000-000000000001";
const nonAdmin = "00000000-0000-4000-8000-000000000002";
const clients = [];
let started = false;

function binary(name, args) {
  const result = spawnSync(join(bin, name + suffix), args, {
    encoding: "utf8", windowsHide: true, timeout: 30000,
  });
  assert.equal(result.status, 0, `${name}: ${result.error?.message || result.stderr || result.stdout}`);
  return result.stdout.trim();
}

const listener = createServer();
await new Promise((resolve, reject) => listener.once("error", reject).listen(0, "127.0.0.1", resolve));
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));

async function connect(role = "service_role") {
  const client = new Client({ host: "127.0.0.1", port, database: "postgres", user: "booking_test", connectionTimeoutMillis: 5000 });
  await client.connect();
  clients.push(client);
  await client.query("set statement_timeout = '8s'");
  assert.equal((await client.query("show transaction_isolation")).rows[0].transaction_isolation, "read committed");
  if (role) await client.query(`set role ${role}`);
  return client;
}
const rpc = async (client, name, args) => (await client.query(
  `select public.${name}(${args.map((_, index) => `$${index + 1}`).join(",")}) as result`, args,
)).rows[0].result;
const migration = (name) => readFileSync(join(root, "supabase", "migrations", name), "utf8");
const datePlus = (day, offset) => new Date(new Date(`${day}T00:00:00Z`).getTime() + offset * 86400000).toISOString().slice(0, 10);
function pending(promise) {
  const state = { settled: false };
  state.promise = promise.then((value) => { state.settled = true; return value; });
  // The waiter asserts lock acquisition first; retain any early rejection until awaited.
  state.promise.catch(() => {});
  return state;
}

try {
  console.log(binary("postgres", ["--version"]));
  console.log(`Synthetic database sandbox: ${sandbox}`);
  binary("initdb", ["-D", dataDir, "-U", "booking_test", "--auth=trust", "--encoding=UTF8", "--no-locale"]);
  binary("pg_ctl", ["-D", dataDir, "-l", join(sandbox, "postgres.log"), "-w", "-o",
    `-h 127.0.0.1 -p ${port} -c max_connections=32 -c shared_buffers=16MB`, "start"]);
  started = true;
  const control = await connect(null);
  await control.query(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    grant usage on schema auth to anon, authenticated, service_role;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    create function public.rls_auto_enable() returns event_trigger language plpgsql as $$begin return; end;$$;
  `);
  // Only schema/function migrations are needed. Historical cleanup scripts are not read.
  for (const name of [
    "20260811075715_booking_core_schema.sql",
    "20260811075804_booking_rls_policies.sql",
    "20260811080023_booking_functions.sql",
    "20260811080258_security_hardening.sql",
    "20260811093247_email_delivery_observability.sql",
    "20260811141827_feedback_schema_and_rls.sql",
    "20260812162440_add_garba_night_event_type.sql",
    "20261130000100_booking_admission_limits.sql",
    "20261130000200_calendar_occupancy_lock.sql",
    "20261201000100_admin_membership_privileges.sql",
  ]) await control.query(migration(name));
  await control.query("insert into auth.users(id,email) values ($1,'owner@example.invalid'),($2,'reader@example.invalid')", [owner, nonAdmin]);
  await control.query("insert into public.admin_users(user_id,role) values ($1,'owner')", [owner]);
  const today = (await control.query("select (now() at time zone 'Asia/Kolkata')::date::text as day")).rows[0].day;
  const day = datePlus(today, 10);
  const a = await connect();
  const b = await connect();
  const c = await connect();
  const bPid = (await b.query("select pg_backend_pid() as pid")).rows[0].pid;
  const clear = () => control.query("truncate public.booking_audit_log, public.booking_reservations, public.calendar_blocks, public.booking_enquiries");
  const create = (client, overrides = {}) => {
    const values = { name: "Offline fixture", phone: "9999999999", email: "fixture@example.invalid", event: "Weddings", date: day, location: "Offline venue", message: "Synthetic regression", source: "test", ...overrides };
    return rpc(client, "create_enquiry", Object.values(values));
  };
  const approve = (client, id, admin = owner) => rpc(client, "approve_booking", [id, admin]);
  const block = (client, date = day) => rpc(client, "block_date", [date, "Other", owner]);
  const invariant = async () => assert.equal((await control.query(`select exists (
    select 1 from public.booking_reservations r join public.calendar_blocks b on b.blocked_date=r.reserved_date
    where r.active and b.active) as conflict`)).rows[0].conflict, false);
  const waitForLock = async (operation) => {
    const end = Date.now() + 4000;
    while (Date.now() < end) {
      const state = (await control.query("select wait_event_type,wait_event from pg_stat_activity where pid=$1", [bPid])).rows[0];
      if (state?.wait_event_type === "Lock" && state?.wait_event === "advisory") return;
      assert.equal(operation.settled, false, "Competing operation must wait for the same-date transaction.");
      await delay(20);
    }
    assert.fail("Competing operation did not reach the date advisory lock.");
  };

  // Approval wins; a block waits, then reports the established reservation.
  let id = (await create(a)).enquiry_id;
  await a.query("begin");
  assert.equal((await approve(a, id)).ok, true);
  await b.query("begin");
  let operation = pending(block(b));
  await waitForLock(operation);
  assert.equal((await block(c, datePlus(day, 1))).ok, true, "A different date must remain independent.");
  await a.query("commit");
  assert.equal((await operation.promise).error, "date_reserved");
  await b.query("commit");
  await invariant();
  assert.equal((await control.query("select count(*)::int as n from public.booking_audit_log where action='approved'")).rows[0].n, 1);
  console.log("PASS: approval-first ordering, independent dates, and one approval audit.");

  // Block wins; approval waits and leaves the enquiry pending.
  await clear();
  id = (await create(a)).enquiry_id;
  await a.query("begin");
  assert.equal((await block(a)).ok, true);
  await b.query("begin");
  operation = pending(approve(b, id));
  await waitForLock(operation);
  await a.query("commit");
  assert.equal((await operation.promise).error, "date_blocked");
  await b.query("commit");
  await invariant();
  assert.equal((await control.query("select status from public.booking_enquiries where id=$1", [id])).rows[0].status, "pending");
  assert.equal((await control.query("select count(*)::int as n from public.booking_audit_log where action='approved'")).rows[0].n, 0);
  console.log("PASS: block-first ordering rejects approval without status/audit mutation.");

  // Rolling back a block releases the lock and its audit; the waiting approval succeeds.
  await clear();
  id = (await create(a)).enquiry_id;
  await a.query("begin");
  assert.equal((await block(a)).ok, true);
  await b.query("begin");
  operation = pending(approve(b, id));
  await waitForLock(operation);
  await a.query("rollback");
  assert.equal((await operation.promise).ok, true);
  await b.query("commit");
  await invariant();
  assert.equal((await control.query("select count(*)::int as n from public.booking_audit_log where action='date_blocked'")).rows[0].n, 0);
  assert.equal((await approve(c, id, nonAdmin)).error, "not_authorized");
  console.log("PASS: rollback releases date lock and does not retain a blocked audit.");

  for (const signature of ["approve_booking(uuid,uuid)", "block_date(date,text,uuid)", "create_enquiry(text,text,text,text,date,text,text,text)"]) {
    for (const role of ["anon", "authenticated", "service_role"]) {
      const allowed = (await control.query("select has_function_privilege($1,$2,'execute') as allowed", [role, `public.${signature}`])).rows[0].allowed;
      assert.equal(allowed, role === "service_role", `${role} privilege on ${signature}`);
    }
  }
  const anon = await connect("anon");
  await assert.rejects(approve(anon, id), { code: "42501" });
  await control.query("insert into public.feedback(name,rating,message) values ('Fixture',5,'Test feedback')");
  const reader = await connect("authenticated");
  await reader.query("select set_config('request.jwt.claim.sub',$1,false)", [nonAdmin]);
  assert.equal((await reader.query("select count(*)::int as n from public.booking_enquiries")).rows[0].n, 0);
  await reader.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
  assert.equal((await reader.query("select count(*)::int as n from public.booking_enquiries")).rows[0].n, 1);
  assert.equal((await reader.query("select id from public.feedback")).rowCount, 1);
  await assert.rejects(reader.query("select private.is_admin($1)", [nonAdmin]), { code: "42501" });
  await control.query("insert into public.admin_users(user_id) values ($1)", [nonAdmin]);
  assert.deepEqual((await reader.query("select user_id from public.admin_users")).rows, [{ user_id: owner }]);
  await control.query("update public.admin_users set active=false where user_id=$1", [owner]);
  assert.equal((await reader.query("select user_id from public.admin_users")).rowCount, 0);
  assert.equal((await reader.query("select id from public.booking_enquiries")).rowCount, 0);
  assert.equal((await reader.query("select id from public.feedback")).rowCount, 0);
  await control.query("update public.admin_users set active=true where user_id=$1", [owner]);
  await control.query("delete from public.admin_users where user_id=$1", [nonAdmin]);
  console.log("PASS: service-only RPC grants, admin authorization, and authenticated RLS.");

  await clear();
  const first = await create(a, { source: "website", phone: "+91 99999 99999", message: "" });
  assert.equal(first.ok, true);
  const duplicate = await create(a, { source: "website", phone: "00919999999999", email: "FIXTURE@EXAMPLE.INVALID", message: "" });
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.enquiry_id, null);
  assert.equal((await control.query("select count(*)::int as n from public.booking_audit_log")).rows[0].n, 1);
  for (let n = 2; n <= 3; n++) assert.equal((await create(a, { source: "website", phone: "09999999999", email: `phone${n}@example.invalid`, message: `Different enquiry ${n}` })).ok, true);
  assert.equal((await create(a, { source: "website", email: "fourth@example.invalid", message: "Fourth enquiry" })).error, "rate_limited");
  await clear();
  for (let n = 1; n <= 3; n++) assert.equal((await create(a, { source: "website", phone: `900000000${n}`, message: `Email quota ${n}` })).ok, true);
  assert.equal((await create(a, { source: "website", phone: "9000000004", message: "Email quota fourth" })).error, "rate_limited");
  console.log("PASS: optional notes, duplicate suppression, normalized-phone and email hourly quotas.");

  const seedQuota = (count, age) => control.query(`insert into public.booking_enquiries
    (name,phone,email,event_type,event_date,location,message,source,created_at)
    select 'Offline quota fixture','8'||lpad(n::text,9,'0'),'quota'||n||'@example.invalid',
      'Weddings',$1::date,'Offline venue','','website',now()-$3::interval
    from generate_series(1,$2::int) n`, [day, count, age]);
  await clear();
  await seedQuota(59, "5 minutes");
  const boundary = await Promise.all([create(a, { source: "website", email: "boundary-a@example.invalid", phone: "9000000001" }), create(b, { source: "website", email: "boundary-b@example.invalid", phone: "9000000002" })]);
  assert.equal(boundary.filter((result) => result.ok).length, 1);
  assert.equal((await control.query("select count(*)::int as n from public.booking_enquiries")).rows[0].n, 60);
  assert.equal((await create(c, { source: "website", email: "boundary-c@example.invalid", phone: "9000000003" })).retry_after_seconds, 3600);
  await clear();
  await seedQuota(199, "2 hours");
  assert.equal((await create(a, { source: "website" })).ok, true);
  assert.equal((await create(b, { source: "website", message: "One beyond daily limit" })).retry_after_seconds, 86400);
  assert.equal((await control.query("select count(*)::int as n from public.booking_enquiries")).rows[0].n, 200);
  console.log("PASS: concurrent 60/hour boundary and 200/day boundary.");

  await clear();
  const workers = await Promise.all(Array.from({ length: 6 }, () => connect()));
  const duplicates = await Promise.all(workers.map((worker) => create(worker, { source: "website" })));
  assert.equal(duplicates.filter((result) => result.enquiry_id).length, 1);
  assert(duplicates.every((result) => result.ok || result.error === "rate_limited"));
  assert.equal((await control.query("select count(*)::int as n from public.booking_enquiries")).rows[0].n, 1);
  assert.equal((await control.query("select count(*)::int as n from public.booking_audit_log")).rows[0].n, 1);
  console.log("PASS: simultaneous duplicate submissions create exactly one enquiry and audit.");
  console.log("All isolated database regression checks passed. No external database or email was accessed.");
} finally {
  await Promise.allSettled(clients.map((client) => client.end()));
  if (started) {
    binary("pg_ctl", ["-D", dataDir, "-m", "fast", "-w", "stop"]);
    console.log("Stopped the isolated PostgreSQL process; synthetic files remain in the printed temp sandbox.");
  }
}
