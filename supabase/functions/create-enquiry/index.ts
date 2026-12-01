// Public endpoint: accept a booking enquiry from the website.
// No JWT required. All validation is repeated here even though the client also validates,
// and the authoritative availability re-check happens inside the create_enquiry RPC.

import { createClient } from "npm:@supabase/supabase-js@2.115.0";
import { throttle, verifyChallenge } from "../_shared/abuse.ts";
import { sendEmail } from "../_shared/email.ts";
import {
  requestContext, readJson, allowedFields, validDate, idempotencyKey, hasControlChars, countDigits,
} from "../_shared/http.ts";

const EVENT_TYPES = [
  "Weddings", "Corporate Events", "Private Parties", "Birthdays", "Anniversaries",
  "Housewarming Ceremonies", "Clubs", "Cultural Events", "Garba Night", "Special Celebrations",
];

const OWNER_EMAIL = "aniketmusicofficial08@gmail.com";
const MAX_BODY_BYTES = 16_000;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;

const esc = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

const formatEventDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

const nowInIndia = () =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "full", timeStyle: "short", timeZone: "Asia/Kolkata",
  }).format(new Date());

const todayInIndia = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

const clean = (value: unknown) => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
// Deliberately does NOT truncate. Slicing to 2000 here ran BEFORE the length check
// below, which made the `message.length > 2000` branch unreachable: an over-long
// message was silently shortened and stored instead of refused. The request body is
// already capped at MAX_BODY_BYTES, so leaving it unsliced stays bounded.
const cleanMultiline = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/[ \t]+/g, " ") : "";

function ownerEmailHtml(row: Record<string, string>) {
  const rows = [
    ["Name", esc(row.name)],
    ["Phone", `<a href="tel:${esc(row.phone.replace(/[^\d+]/g, ""))}" style="color:#d6a84f;text-decoration:none">${esc(row.phone)}</a>`],
    ["Email", `<a href="mailto:${esc(row.email)}" style="color:#d6a84f;text-decoration:none">${esc(row.email)}</a>`],
    ["Event Type", esc(row.event_type)],
    ["Event Date", esc(formatEventDate(row.event_date))],
    ["Location", esc(row.location)],
    ["Received", esc(nowInIndia()) + " IST"],
  ].map(([label, value]) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid rgba(242,234,217,.12);color:#a9a08f;font-size:11px;letter-spacing:.14em;text-transform:uppercase;width:130px;vertical-align:top">${label}</td>
      <td style="padding:10px 0;border-bottom:1px solid rgba(242,234,217,.12);color:#f2ead9;font-size:15px">${value}</td>
    </tr>`).join("");

  return `<!doctype html><html><body style="margin:0;padding:24px;background:#0a0907;font-family:Helvetica,Arial,sans-serif">
  <div style="max-width:600px;margin:0 auto;background:#11100d;border:1px solid rgba(214,168,79,.25);padding:32px">
    <p style="margin:0 0 4px;color:#d6a84f;font-size:11px;letter-spacing:.22em;text-transform:uppercase">New Booking Enquiry</p>
    <h1 style="margin:0 0 24px;color:#f2ead9;font-size:24px;font-weight:400">Aniket Patel &amp; Band</h1>
    <table style="width:100%;border-collapse:collapse">${rows}</table>
    <p style="margin:24px 0 8px;color:#a9a08f;font-size:11px;letter-spacing:.14em;text-transform:uppercase">Message</p>
    <p style="margin:0;color:#f2ead9;font-size:15px;line-height:1.6;white-space:pre-wrap">${esc(row.message)}</p>
    <p style="margin:28px 0 0;padding-top:16px;border-top:1px solid rgba(242,234,217,.12);color:#6f695f;font-size:12px">
      Review and approve this enquiry in your admin dashboard.
    </p>
  </div></body></html>`;
}

Deno.serve(async (req: Request) => {
  const { json, failure, early } = requestContext(req, "POST", false);
  if (early) return early;

  try {
    const body = await readJson(req, MAX_BODY_BYTES);
    allowedFields(body, ["name", "phone", "email", "eventType", "eventDate", "location", "message", "company", "website", "turnstileToken"]);

    // Honeypot: real people never fill this. Answer 200 so bots learn nothing.
    if (clean(body.company) !== "" || clean(body.website) !== "") {
      return json({ ok: true, enquiryId: null });
    }

    const name = clean(body.name);
    const phone = clean(body.phone);
    const email = clean(body.email).toLowerCase();
    const eventType = clean(body.eventType);
    const eventDate = clean(body.eventDate);
    const location = clean(body.location);
    const message = cleanMultiline(body.message);

    const invalid = (field: string, error = "invalid_input") =>
      json({ ok: false, error, field }, 400);

    if (hasControlChars(body.name) || name.length < 2 || name.length > 120) return invalid("name");
    const digits = countDigits(phone);
    if (hasControlChars(body.phone) || phone.length < 6 || phone.length > 32 ||
        !/^[\d+()\-\s]+$/.test(phone) || digits < 6 || digits > 15) return invalid("phone");
    if (hasControlChars(body.email) || email.length > 254 || !EMAIL_RE.test(email)) return invalid("email");
    if (hasControlChars(body.eventType) || !EVENT_TYPES.includes(eventType)) return invalid("eventType");
    if (hasControlChars(body.eventDate) || !validDate(eventDate)) return invalid("eventDate");
    if (hasControlChars(body.location) || location.length < 2 || location.length > 200) return invalid("location");
    if (hasControlChars(body.message, true) || message.length < 1 || message.length > 2000) return invalid("message");
    if (eventDate < todayInIndia()) return invalid("eventDate", "event_date_in_past");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    const requestId = idempotencyKey(req);
    await verifyChallenge(body.turnstileToken, "enquiry");
    await throttle(supabase, "enquiry", email);
    const { data, error } = await supabase.rpc("create_enquiry_once", {
      p_request_id: requestId,
      p_payload: { name, phone, email, eventType, eventDate, location, message },
    });

    if (error) {
      console.error("create_enquiry_rpc_error");
      return json({ ok: false, error: "server_error" }, 500);
    }
    if (!data?.ok) {
      const code = data?.error ?? "server_error";
      if (code === "rate_limited") {
        const retryAfter = Math.max(1, Number(data?.retry_after_seconds) || 60);
        return json({ ok: false, error: code, retryAfter }, 429, { "Retry-After": String(retryAfter) });
      }
      const status = ["date_unavailable", "idempotency_conflict"].includes(code) ? 409 : 400;
      return json({ ok: false, error: code }, status);
    }

    const enquiryId = data.enquiry_id as string;

    const outcome = await sendEmail(supabase, enquiryId, "new_enquiry", {
      to: [OWNER_EMAIL], reply_to: email, subject: "New Booking Enquiry — Aniket Patel & Band",
      html: ownerEmailHtml({ name, phone, email, event_type: eventType, event_date: eventDate, location, message }),
    });

    // The enquiry is stored regardless of email outcome; the visitor is not shown
    // provider details.
    return json({ ok: true, enquiryId, emailStatus: outcome.status });
  } catch (err) {
    return failure(err);
  }
});
