// Admin endpoint: approve / deny / cancel a booking, and retry a failed approval email.
//
// Authorization is never taken from the request body. The caller's JWT is verified against
// the auth server, then the resolved user id is checked against admin_users. Only after both
// pass is the atomic RPC invoked — and the RPC re-verifies admin status itself.

import { createClient } from "npm:@supabase/supabase-js@2.115.0";
import { throttle } from "../_shared/abuse.ts";
import { sendEmail } from "../_shared/email.ts";
import { requestContext, readJson, allowedFields, idempotencyKey } from "../_shared/http.ts";

const ACTIONS = ["approve", "deny", "cancel", "retry_approval_email"] as const;
type Action = typeof ACTIONS[number];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/;

const esc = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

const formatEventDate = (iso: string) => {
  const [y, m, d] = String(iso).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

function approvalEmailHtml(row: { name: string; event_type: string; event_date: string; location: string }) {
  const line = (label: string, value: string) => `
    <tr>
      <td style="padding:9px 0;border-bottom:1px solid rgba(242,234,217,.12);color:#a9a08f;font-size:11px;letter-spacing:.14em;text-transform:uppercase;width:130px">${label}</td>
      <td style="padding:9px 0;border-bottom:1px solid rgba(242,234,217,.12);color:#f2ead9;font-size:15px">${value}</td>
    </tr>`;

  return `<!doctype html><html><body style="margin:0;padding:24px;background:#0a0907;font-family:Helvetica,Arial,sans-serif">
  <div style="max-width:600px;margin:0 auto;background:#11100d;border:1px solid rgba(214,168,79,.25);padding:32px">
    <p style="margin:0 0 4px;color:#d6a84f;font-size:11px;letter-spacing:.22em;text-transform:uppercase">Booking Approved</p>
    <h1 style="margin:0 0 24px;color:#f2ead9;font-size:24px;font-weight:400">Aniket Patel &amp; Band</h1>
    <p style="margin:0 0 18px;color:#f2ead9;font-size:16px">Hello ${esc(row.name)},</p>
    <p style="margin:0 0 24px;color:#c6bdad;font-size:15px;line-height:1.6">
      Your booking enquiry with Aniket Patel &amp; Band has been approved.
    </p>
    <table style="width:100%;border-collapse:collapse">
      ${line("Event Type", esc(row.event_type))}
      ${line("Event Date", esc(formatEventDate(row.event_date)))}
      ${line("Location", esc(row.location))}
    </table>
    <p style="margin:24px 0 0;color:#d6a84f;font-size:15px">Your booking date has been reserved.</p>
    <p style="margin:16px 0 0;color:#c6bdad;font-size:14px;line-height:1.6">
      For further communication, Aniket Patel &amp; Band may contact you using the
      information you provided with your enquiry.
    </p>
    <p style="margin:28px 0 0;padding-top:16px;border-top:1px solid rgba(242,234,217,.12);color:#8f887c;font-size:14px">
      Aniket Patel &amp; Band
    </p>
  </div></body></html>`;
}

function approvalEmailText(row: { name: string; event_type: string; event_date: string; location: string }) {
  return `Hello ${row.name},

Your booking enquiry with Aniket Patel & Band has been approved.

Event Type:
${row.event_type}

Event Date:
${formatEventDate(row.event_date)}

Location:
${row.location}

Your booking date has been reserved.

For further communication, Aniket Patel & Band may contact you using the information
you provided with your enquiry.

Aniket Patel & Band`;
}

Deno.serve(async (req: Request) => {
  const { json, failure, early } = requestContext(req, "POST", true);
  if (early) return early;

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) return json({ ok: false, error: "unauthenticated" }, 401);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );

    // 1. Authentication — verify the JWT against the auth server.
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    const user = userData?.user;
    if (userError || !user) return json({ ok: false, error: "unauthenticated" }, 401);

    // 2. Authorization — membership in admin_users, never the request's email claim.
    const { data: admin, error: adminError } = await supabase
      .from("admin_users")
      .select("user_id")
      .eq("user_id", user.id)
      .eq("active", true)
      .maybeSingle();
    if (adminError) {
      console.error("admin_lookup_error");
      return json({ ok: false, error: "server_error" }, 500);
    }
    if (!admin) return json({ ok: false, error: "not_authorized" }, 403);

    // The browser may name an action and an enquiry id. Nothing else is ever trusted —
    // in particular, no email address is read from the request body.
    const body = await readJson(req);
    allowedFields(body, ["action", "enquiryId"]);
    const action = (typeof body?.action === "string" ? body.action : "") as Action;
    const enquiryId = typeof body?.enquiryId === "string" ? body.enquiryId : "";

    if (!ACTIONS.includes(action)) return json({ ok: false, error: "invalid_action" }, 400);
    if (!UUID_RE.test(enquiryId)) return json({ ok: false, error: "invalid_enquiry_id" }, 400);

    await throttle(supabase, "admin", user.id);
    if (action === "retry_approval_email") {
      await throttle(supabase, "email_retry", user.id);
      // Recipient is re-read from the database, exactly as on the approve path.
      const { data: row, error } = await supabase
        .from("booking_enquiries")
        .select("id, name, email, event_type, event_date, location, status")
        .eq("id", enquiryId)
        .maybeSingle();
      if (error) {
        console.error("retry_lookup_error");
        return json({ ok: false, error: "server_error" }, 500);
      }
      if (!row) return json({ ok: false, error: "enquiry_not_found" }, 404);
      if (row.status !== "approved") return json({ ok: false, error: "enquiry_not_approved" }, 409);

      // The reservation must already exist; retry sends mail only and never re-approves.
      const { count, error: reservationError } = await supabase
        .from("booking_reservations")
        .select("id", { count: "exact", head: true })
        .eq("enquiry_id", enquiryId)
        .eq("active", true);
      if (reservationError) return json({ ok: false, error: "server_error" }, 500);
      if (!count) return json({ ok: false, error: "reservation_missing" }, 409);
      const recipient = String(row.email ?? "").trim();
      if (!EMAIL_RE.test(recipient)) return json({ ok: false, error: "invalid_email" }, 400);

      const outcome = await sendEmail(supabase, enquiryId, "approval", {
        to: [recipient], subject: "Booking Approved — Aniket Patel & Band",
        html: approvalEmailHtml(row), text: approvalEmailText(row),
      });
      return json({ ok: true, emailStatus: outcome.status });
    }

    const { data, error } = await supabase.rpc("admin_mutation_once", {
      p_request_id: idempotencyKey(req), p_admin_id: user.id,
      p_operation: action, p_payload: { enquiryId },
    });
    if (error) {
      console.error("admin_mutation_error");
      return json({ ok: false, error: "server_error" }, 500);
    }
    if (!data?.ok) {
      const code = data?.error ?? "server_error";
      const status = code === "not_authorized" ? 403 : code === "enquiry_not_found" ? 404 : 409;
      return json({ ok: false, error: code, status: data?.status }, status);
    }

    if (action !== "approve") return json({ ok: true });

    // The reservation is already committed. An email failure must never undo it — it is
    // recorded so the admin can retry from the dashboard.
    const outcome = await sendEmail(supabase, enquiryId, "approval", {
      to: [data.email], subject: "Booking Approved — Aniket Patel & Band",
      html: approvalEmailHtml(data), text: approvalEmailText(data),
    });

    return json({ ok: true, reservationId: data.reservation_id, emailStatus: outcome.status });
  } catch (err) {
    return failure(err);
  }
});
