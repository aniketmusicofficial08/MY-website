import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createContext, runInContext } from "node:vm";
import { BodyReadError, readJsonObject } from "../supabase/functions/_shared/request-body.js";
import { addIsoDays, isValidIsoDate } from "../supabase/functions/_shared/date.js";

const enquiryId = "11111111-1111-4111-8111-111111111111";
const adminHeaders = { Authorization: "Bearer offline-fixture" };
const futureDate = () => addIsoDays(new Date().toISOString().slice(0, 10), 7);
const enquiry = () => ({
  name: "Offline Example", phone: "+91 99999 99999", email: "offline@example.invalid",
  eventType: "Weddings", eventDate: futureDate(), location: "Offline venue", message: "",
});
const row = () => ({
  id: enquiryId, name: "Offline Example", email: "offline@example.invalid", status: "approved",
  event_type: "Weddings", event_date: futureDate(), location: "Offline venue",
});
const post = (body, headers = {}) => new Request("https://offline.invalid/function", {
  method: "POST", headers, body: JSON.stringify(body),
});

// Real handler source with all account, database, and provider boundaries replaced.
// No production config, network, or project server is loaded by this fixture.
function edge(name, options = {}) {
  const calls = { rpc: [], email: [], logs: [] };
  let handler;
  const defaultResult = (rpcName) => {
    if (rpcName === "get_availability") return { data: [], error: null };
    if (rpcName === "create_enquiry") return { data: { ok: true, enquiry_id: enquiryId }, error: null };
    if (rpcName === "approve_booking") return { data: { ok: true, ...row(), reservation_id: "offline-reservation" }, error: null };
    return { data: { ok: true }, error: null };
  };
  const client = {
    auth: { async getUser() { return { data: { user: { id: "offline-admin" } }, error: null }; } },
    from(table) {
      const result = () => {
        if (options.lookup) return options.lookup(table);
        if (table === "admin_users") return { data: { user_id: "offline-admin" }, error: null };
        if (table === "booking_enquiries") return { data: row(), error: null };
        return { count: 1, error: null };
      };
      return {
        select() { return this; }, eq() { return this; },
        async maybeSingle() { return result(); },
        then(resolve, reject) { return Promise.resolve().then(result).then(resolve, reject); },
      };
    },
    async rpc(rpcName, payload) {
      calls.rpc.push({ name: rpcName, payload });
      return options.rpc ? options.rpc(rpcName, payload, defaultResult) : defaultResult(rpcName);
    },
  };
  const context = createContext({
    BodyReadError, readJsonObject, addIsoDays, isValidIsoDate, Request, Response, URL,
    console: {
      log(...args) { calls.logs.push(args); }, error(...args) { calls.logs.push(args); },
    },
    Deno: {
      serve(fn) { handler = fn; },
      env: { get(key) { return key === "RESEND_API_KEY" && options.noEmailKey ? undefined : "offline-fixture"; } },
    },
    createClient() { return client; },
    async fetch(url, init) {
      calls.email.push({ url, body: JSON.parse(init.body) });
      return options.email ? options.email() : new Response('{"id":"offline-email"}', { status: 200 });
    },
  });
  runInContext(readFileSync(new URL("../supabase/functions/_shared/email-audit.js", import.meta.url), "utf8")
    .replace(/^export /gm, ""), context);
  const source = readFileSync(new URL(`../supabase/functions/${name}/index.ts`, import.meta.url), "utf8")
    .replace(/^import .*;\r?\n/gm, "");
  runInContext(stripTypeScriptTypes(source), context);
  return { handler, calls };
}

test("availability rejects nonexistent and malformed dates before computing defaults or calling the database", async () => {
  for (const query of ["from=invalid", "from=2027-02-29", "from=0000-01-01", "from=2028-02-30", "from=2028-02-29&to=2028-02-28", "from=2028-02-29&to=2028-13-01", "from="]) {
    const { handler, calls } = edge("get-availability");
    const response = await handler(new Request(`https://offline.invalid/availability?${query}`));
    assert.equal(response.status, 400, query);
    assert.deepEqual(await response.json(), { ok: false, error: "invalid_range" });
    assert.equal(calls.rpc.length, 0);
  }
  for (const [query, from, to] of [
    ["from=2028-02-29", "2028-02-29", "2028-05-01"],
    ["from=2027-01-01&to=2030-01-01", "2027-01-01", "2028-02-05"],
    ["from=9999-12-31", "9999-12-31", "9999-12-31"],
  ]) {
    const { handler, calls } = edge("get-availability");
    const response = await handler(new Request(`https://offline.invalid/availability?${query}`));
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.from, from); assert.equal(data.to, to);
    assert.equal(calls.rpc[0].payload.p_to, to);
  }
});

test("public enquiry and authenticated calendar reject impossible days without mutation", async () => {
  for (const date of ["2027-02-29", "0000-01-01", "2028-04-31"]) {
    const publicEndpoint = edge("create-enquiry");
    const publicResponse = await publicEndpoint.handler(post({ ...enquiry(), eventDate: date }));
    assert.equal(publicResponse.status, 400);
    assert.equal((await publicResponse.json()).field, "eventDate");
    assert.equal(publicEndpoint.calls.rpc.length, 0);
    const admin = edge("admin-calendar");
    assert.equal((await admin.handler(post({ action: "block", date }, adminHeaders))).status, 400);
    assert.equal(admin.calls.rpc.length, 0);
  }
  const admin = edge("admin-calendar");
  assert.equal((await admin.handler(post({ action: "block", date: "2028-02-29" }, adminHeaders))).status, 200);
  assert.equal(admin.calls.rpc[0].name, "block_date");
});

test("public field limits reject excess input while blank optional notes remain accepted", async () => {
  for (const [field, value] of [["name", "n".repeat(121)], ["phone", "1".repeat(33)], ["email", `${"a".repeat(250)}@example.invalid`], ["location", "v".repeat(201)], ["message", "m".repeat(2001)]]) {
    const { handler, calls } = edge("create-enquiry");
    const response = await handler(post({ ...enquiry(), [field]: value }));
    assert.equal(response.status, 400, field);
    assert.equal((await response.json()).field, field);
    assert.equal(calls.rpc.length, 0);
  }
  const { handler, calls } = edge("create-enquiry");
  const data = enquiry(); delete data.message;
  assert.equal((await handler(post(data))).status, 200);
  assert.equal(calls.rpc[0].payload.p_message, "");
});

test("availability projects public fields only and logs fixed database failure codes", async () => {
  const visible = edge("get-availability", {
    rpc: () => ({ data: [{ day: "2028-02-29", status: "blocked", private_field: "fixture-only" }], error: null }),
  });
  const response = await visible.handler(new Request("https://offline.invalid/availability?from=2028-02-29"));
  assert.deepEqual((await response.json()).days, [{ date: "2028-02-29", status: "blocked" }]);
  for (const throws of [false, true]) {
    const { handler, calls } = edge("get-availability", {
      rpc() { if (throws) throw new Error("fixture-detail-must-not-log"); return { data: null, error: { message: "fixture-detail-must-not-log" } }; },
    });
    assert.equal((await handler(new Request("https://offline.invalid/availability?from=2028-02-29"))).status, 500);
    assert.doesNotMatch(JSON.stringify(calls.logs), /fixture-detail-must-not-log/);
  }
});

test("retry lookup failures stop email and distinguish database failure from missing reservation", async () => {
  for (const failure of ["row-error", "row-throw", "reservation-error", "reservation-throw", "reservation-missing"]) {
    const { handler, calls } = edge("admin-booking", {
      lookup(table) {
        if (table === "admin_users") return { data: { user_id: "offline-admin" }, error: null };
        if (table === "booking_enquiries") {
          if (failure === "row-throw") throw new Error("fixture-detail-must-not-log");
          return failure === "row-error" ? { data: null, error: { message: "fixture-detail-must-not-log" } } : { data: row(), error: null };
        }
        if (failure === "reservation-throw") throw new Error("fixture-detail-must-not-log");
        return { count: 0, error: failure === "reservation-error" ? { message: "fixture-detail-must-not-log" } : null };
      },
    });
    const response = await handler(post({ action: "retry_approval_email", enquiryId }, adminHeaders));
    assert.equal(response.status, failure === "reservation-missing" ? 409 : 500, failure);
    assert.equal(calls.email.length, 0); assert.equal(calls.rpc.length, 0);
    assert.doesNotMatch(JSON.stringify(calls.logs), /fixture-detail-must-not-log/);
  }
});

test("approval preserves committed success and exact provider outcome when its audit fails", async () => {
  for (const audit of ["success", "returned-error", "thrown-error"]) {
    for (const email of ["accepted", "rejected", "unreachable", "not-configured"]) {
      const { handler, calls } = edge("admin-booking", {
        noEmailKey: email === "not-configured",
        email() {
          if (email === "unreachable") throw new Error("fixture-provider-detail");
          return new Response('{"id":"offline-email"}', { status: email === "rejected" ? 503 : 200 });
        },
        rpc(name, payload, fallback) {
          if (name === "record_email_attempt" && audit === "returned-error") return { error: { message: "fixture-detail-must-not-log" } };
          if (name === "record_email_attempt" && audit === "thrown-error") throw new Error("fixture-detail-must-not-log");
          return fallback(name);
        },
      });
      const response = await handler(post({ action: "approve", enquiryId }, adminHeaders));
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.ok, true); assert.equal(data.reservationId, "offline-reservation");
      assert.equal(data.emailStatus, email === "accepted" ? "sent" : email === "not-configured" ? "not_configured" : "failed");
      assert.equal(data.emailLoggingFailed, audit === "success" ? undefined : true);
      assert.equal(calls.rpc[0].name, "approve_booking");
      assert.equal(calls.rpc[1].name, "record_email_attempt");
      assert.doesNotMatch(JSON.stringify(calls.logs), /fixture-detail-must-not-log|fixture-provider-detail/);
    }
  }
});

test("retry attempts both audit writes and warns if either audit is unavailable", async () => {
  for (const failedRpc of [null, "record_email_attempt", "log_email_retry"]) {
    for (const throws of [false, true]) {
      const { handler, calls } = edge("admin-booking", {
        rpc(name, payload, fallback) {
          if (name !== failedRpc) return fallback(name);
          if (throws) throw new Error("fixture-detail-must-not-log");
          return { error: { message: "fixture-detail-must-not-log" } };
        },
      });
      const response = await handler(post({ action: "retry_approval_email", enquiryId }, adminHeaders));
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.emailStatus, "sent");
      assert.equal(data.emailLoggingFailed, failedRpc ? true : undefined);
      assert.deepEqual(calls.rpc.map(({ name }) => name), ["record_email_attempt", "log_email_retry"]);
      assert.equal(calls.email.length, 1);
      assert.deepEqual(calls.email[0].body.to, ["offline@example.invalid"]);
      assert.doesNotMatch(JSON.stringify(calls.logs), /fixture-detail-must-not-log/);
    }
  }
});

test("public enquiry stays successful with no admin-only flag after returned or thrown audit failure", async () => {
  for (const throws of [false, true]) {
    const { handler, calls } = edge("create-enquiry", {
      rpc(name, payload, fallback) {
        if (name !== "record_email_attempt") return fallback(name);
        if (throws) throw new Error("fixture-detail-must-not-log");
        return { error: { message: "fixture-detail-must-not-log" } };
      },
    });
    const response = await handler(post(enquiry()));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, enquiryId });
    assert.equal(calls.email.length, 1);
    assert.doesNotMatch(JSON.stringify(calls.logs), /fixture-detail-must-not-log/);
  }
});

test("bounded receipt parsing preserves provider acceptance for null, malformed, or oversized metadata", async () => {
  for (const endpoint of ["admin-booking", "create-enquiry"]) {
    for (const receipt of ["null", "{invalid", '{"id":42}', JSON.stringify({ note: "m".repeat(16_001) })]) {
      const { handler, calls } = edge(endpoint, {
        email: () => new Response(receipt, { status: 200 }),
      });
      const request = endpoint === "admin-booking"
        ? post({ action: "approve", enquiryId }, adminHeaders) : post(enquiry());
      const response = await handler(request);
      assert.equal(response.status, 200);
      const recorded = calls.rpc.find(({ name }) => name === "record_email_attempt");
      assert.equal(recorded.payload.p_status, "sent");
      assert.equal(recorded.payload.p_detail.message_id, null);
      if (endpoint === "admin-booking") assert.equal((await response.json()).emailStatus, "sent");
    }
  }
});
