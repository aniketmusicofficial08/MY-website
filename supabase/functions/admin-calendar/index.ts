// Admin endpoint: block / unblock a calendar date.
// Same authentication + authorization contract as admin-booking.

import { createClient } from "npm:@supabase/supabase-js@2.115.0";
import { throttle } from "../_shared/abuse.ts";
import { requestContext, readJson, allowedFields, validDate, idempotencyKey, hasControlChars } from "../_shared/http.ts";

const ACTIONS = ["block", "unblock"] as const;
type Action = typeof ACTIONS[number];

const REASONS = ["Holiday", "Unavailable", "Personal", "Other"];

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

    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    const user = userData?.user;
    if (userError || !user) return json({ ok: false, error: "unauthenticated" }, 401);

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

    const body = await readJson(req);
    allowedFields(body, ["action", "date", "reason"]);
    const action = typeof body?.action === "string" ? body.action as Action : ("" as Action);
    const date = typeof body?.date === "string" ? body.date : "";
    const rawReason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (hasControlChars(body?.reason) || rawReason.length > 200) return json({ ok: false, error: "invalid_reason" }, 400);
    const reason = REASONS.includes(rawReason) ? rawReason : (rawReason ? "Other" : null);

    if (!ACTIONS.includes(action)) return json({ ok: false, error: "invalid_action" }, 400);
    if (!validDate(date)) return json({ ok: false, error: "invalid_date" }, 400);

    await throttle(supabase, "admin", user.id);
    const { data, error } = await supabase.rpc("admin_mutation_once", {
      p_request_id: idempotencyKey(req), p_admin_id: user.id,
      p_operation: action, p_payload: { date, reason },
    });

    if (error) {
      console.error(`${action}_date_error`);
      return json({ ok: false, error: "server_error" }, 500);
    }
    if (!data?.ok) {
      const code = data?.error ?? "server_error";
      const status = code === "not_authorized" ? 403 : 409;
      return json({ ok: false, error: code }, status);
    }

    return json({ ok: true, ...data });
  } catch (err) {
    return failure(err);
  }
});
