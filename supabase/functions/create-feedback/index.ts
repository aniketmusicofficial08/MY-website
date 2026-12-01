// Public endpoint: accept visitor feedback from the website.
// No JWT required. Everything the client validates is validated again here, and the
// row lands with status='pending' — nothing submitted through this endpoint is ever
// visible publicly until an admin approves it.

import { createClient } from "npm:@supabase/supabase-js@2.115.0";
import { throttle, verifyChallenge } from "../_shared/abuse.ts";
import {
  requestContext, readJson, allowedFields, idempotencyKey, hasControlChars, countDigits,
} from "../_shared/http.ts";

const EVENT_TYPES = [
  "Weddings", "Corporate Events", "Private Parties", "Birthdays", "Anniversaries",
  "Housewarming Ceremonies", "Clubs", "Cultural Events", "Garba Night", "Special Celebrations", "Other",
];

const MAX_BODY_BYTES = 8_000;
const MESSAGE_MAX = 1200;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;
const PHONE_RE = /^[\d+()\-\s]{6,32}$/;

const clean = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

const cleanMultiline = (value: unknown) =>
  typeof value === "string"
    ? value.trim().replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n")
    : "";

Deno.serve(async (req: Request) => {
  const { json, failure, early } = requestContext(req, "POST", false);
  if (early) return early;

  try {
    const body = await readJson(req, MAX_BODY_BYTES);
    allowedFields(body, ["name", "phone", "email", "eventType", "message", "rating", "company", "website", "turnstileToken"]);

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

    if (hasControlChars(body.name) || name.length < 2 || name.length > 120) return invalid("name");
    if (hasControlChars(body.email) || (email && (email.length > 254 || !EMAIL_RE.test(email)))) return invalid("email");
    if (hasControlChars(body.phone)) return invalid("phone");
    if (phone) {
      const digits = countDigits(phone);
      if (!PHONE_RE.test(phone) || digits < 6 || digits > 15) return invalid("phone");
    }
    if (hasControlChars(body.eventType) || (eventType && !EVENT_TYPES.includes(eventType))) return invalid("eventType");
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return invalid("rating");
    if (hasControlChars(body.message, true) || message.length < 1 || message.length > MESSAGE_MAX) return invalid("message");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    const requestId = idempotencyKey(req);
    await verifyChallenge(body.turnstileToken, "feedback");
    await throttle(supabase, "feedback", email || phone || name.toLowerCase());
    const { data, error } = await supabase.rpc("create_feedback_once", {
      p_request_id: requestId, p_payload: { name, email, phone, eventType, rating, message },
    });

    if (error) {
      console.error("create_feedback_insert_error");
      return json({ ok: false, error: "server_error" }, 500);
    }

    if (!data?.ok) {
      const code = data?.error ?? "server_error";
      return json({ ok: false, error: code }, code === "invalid_input" ? 400 : 409);
    }
    return json({ ok: true, feedbackId: data.feedback_id });
  } catch (err) {
    return failure(err);
  }
});
