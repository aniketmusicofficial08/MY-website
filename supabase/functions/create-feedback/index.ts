// Public endpoint: accept visitor feedback from the website.
// No JWT required. Everything the client validates is validated again here, and the
// row lands with status='pending' — nothing submitted through this endpoint is ever
// visible publicly until an admin approves it.

import { createClient } from "jsr:@supabase/supabase-js@2";

const EVENT_TYPES = [
  "Weddings", "Corporate Events", "Private Parties", "Birthdays", "Anniversaries",
  "Housewarming Ceremonies", "Clubs", "Cultural Events", "Special Celebrations", "Other",
];

const MAX_BODY_BYTES = 8_000;
const MESSAGE_MAX = 1200;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;
const PHONE_RE = /^[\d+()\-\s]{6,32}$/;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const clean = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

const cleanMultiline = (value: unknown) =>
  typeof value === "string"
    ? value.trim().replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").slice(0, MESSAGE_MAX)
    : "";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ ok: false, error: "invalid_json" }, 400);
    }

    // Honeypot: real people never fill this. Answer 200 so bots learn nothing.
    if (clean(body.company) !== "" || clean(body.website) !== "") {
      return json({ ok: true, feedbackId: null });
    }

    const name = clean(body.name);
    const email = clean(body.email).toLowerCase();
    const phone = clean(body.phone);
    const eventType = clean(body.eventType);
    const message = cleanMultiline(body.message);
    const rating = Number(body.rating);

    const invalid = (field: string) => json({ ok: false, error: "invalid_input", field }, 400);

    if (name.length < 2 || name.length > 120) return invalid("name");
    if (email && (email.length > 254 || !EMAIL_RE.test(email))) return invalid("email");
    if (phone && !PHONE_RE.test(phone)) return invalid("phone");
    if (eventType && !EVENT_TYPES.includes(eventType)) return invalid("eventType");
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return invalid("rating");
    if (message.length < 1 || message.length > MESSAGE_MAX) return invalid("message");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    // Idempotence guard. A retried or double-fired POST must not create a second row;
    // the browser also blocks this, but the browser is not the security boundary.
    const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const { data: recent, error: recentError } = await supabase
      .from("feedback")
      .select("id")
      .eq("name", name)
      .eq("message", message)
      .gte("created_at", since)
      .limit(1);

    if (recentError) {
      console.error("feedback_duplicate_check_error", recentError.message);
      return json({ ok: false, error: "server_error" }, 500);
    }
    if (recent && recent.length > 0) {
      return json({ ok: true, feedbackId: recent[0].id, duplicate: true });
    }

    const { data, error } = await supabase
      .from("feedback")
      .insert({
        name,
        email: email || null,
        phone: phone || null,
        event_type: eventType || null,
        rating,
        message,
        status: "pending",
        source: "website",
      })
      .select("id")
      .single();

    if (error) {
      console.error("create_feedback_insert_error", error.message);
      return json({ ok: false, error: "server_error" }, 500);
    }

    return json({ ok: true, feedbackId: data.id });
  } catch (err) {
    console.error("create_feedback_unhandled", String(err));
    return json({ ok: false, error: "server_error" }, 500);
  }
});
