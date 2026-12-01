// Admin endpoint: moderate one feedback row.
// Same authentication + authorization contract as admin-booking and admin-calendar:
// the JWT is verified server-side, admin_users membership is re-checked, and the
// mutation itself happens inside a SECURITY DEFINER RPC that checks admin again.

import { createClient } from "npm:@supabase/supabase-js@2.115.0";
import { throttle } from "../_shared/abuse.ts";
import { requestContext, readJson, allowedFields, idempotencyKey } from "../_shared/http.ts";

const ACTIONS: Record<string, string> = {
  approve: "approved",
  reject: "rejected",
  reset: "pending",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    allowedFields(body, ["action", "feedbackId"]);
    const action = typeof body?.action === "string" ? body.action : "";
    const feedbackId = typeof body?.feedbackId === "string" ? body.feedbackId : "";

    const status = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
    if (!status) return json({ ok: false, error: "invalid_action" }, 400);
    if (!UUID_RE.test(feedbackId)) return json({ ok: false, error: "invalid_input" }, 400);

    await throttle(supabase, "admin", user.id);
    const { data, error } = await supabase.rpc("admin_mutation_once", {
      p_request_id: idempotencyKey(req), p_admin_id: user.id,
      p_operation: "feedback", p_payload: { feedbackId, status },
    });

    if (error) {
      console.error("set_feedback_status_error");
      return json({ ok: false, error: "server_error" }, 500);
    }
    if (!data?.ok) {
      const code = data?.error ?? "server_error";
      const httpStatus = code === "not_authorized" ? 403 : code === "feedback_not_found" ? 404 : 409;
      return json({ ok: false, error: code }, httpStatus);
    }

    return json({ ok: true, ...data });
  } catch (err) {
    return failure(err);
  }
});
