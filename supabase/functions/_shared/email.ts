import type { SupabaseClient } from "npm:@supabase/supabase-js@2.115.0";

type EmailPayload = { to: string[]; subject: string; html: string; text?: string; reply_to?: string };
export type EmailOutcome = { status: string; detail: Record<string, unknown> };

export async function sendEmail(client: SupabaseClient, enquiryId: string, kind: "new_enquiry" | "approval", payload: EmailPayload): Promise<EmailOutcome> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("BOOKING_FROM_EMAIL");
  if (!apiKey || !from) {
    const { error } = await client.rpc("record_email_attempt", {
      p_enquiry_id: enquiryId, p_kind: kind, p_status: "not_configured", p_detail: { reason: "email_not_configured" },
    });
    return { status: error ? "reconciliation_required" : "not_configured", detail: {} };
  }
  // The DB stores the FIRST payload so retries have identical bytes and recipient.
  const { data: claim, error } = await client.rpc("claim_booking_email", {
    p_enquiry_id: enquiryId, p_kind: kind, p_payload: { from, ...payload },
  });
  if (error || !claim) return { status: "failed", detail: { reason: "email_claim_failed" } };
  if (!claim.claimed) return { status: claim.status, detail: {} };
  let status = "failed";
  let detail: Record<string, unknown> = { reason: "provider_unavailable" };
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json",
        "Idempotency-Key": `booking/${enquiryId}/${kind}` },
      body: JSON.stringify(claim.payload),
    });
    const result = await response.json().catch(() => ({}));
    status = response.ok && typeof result.id === "string" ? "sent" : "failed";
    detail = { provider: "resend", http_status: response.status,
      message_id: status === "sent" ? result.id : null };
  } catch { /* Ambiguous provider outcome is retried only with the same persisted key/payload. */ }
  const { error: finishError } = await client.rpc("finish_booking_email", {
    p_enquiry_id: enquiryId, p_kind: kind, p_claim: claim.claim, p_status: status, p_detail: detail,
  });
  if (finishError) return { status: "reconciliation_required", detail: { reason: "email_record_failed" } };
  // "sent" is the existing UI vocabulary for provider acceptance, never inbox delivery.
  return { status, detail };
}
