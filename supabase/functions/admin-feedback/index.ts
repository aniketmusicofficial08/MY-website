// Admin endpoint: moderate one feedback row.
// Same authentication + authorization contract as admin-booking and admin-calendar:
// the JWT is verified server-side, admin_users membership is re-checked, and the
// mutation itself happens inside a SECURITY DEFINER RPC that checks admin again.

import { createClient } from "jsr:@supabase/supabase-js@2";

const ACTIONS: Record<string, string> = {
  approve: "approved",
  reject: "rejected",
  reset: "pending",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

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
      console.error("admin_lookup_error", adminError.message);
      return json({ ok: false, error: "server_error" }, 500);
    }
    if (!admin) return json({ ok: false, error: "not_authorized" }, 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action ?? "");
    const feedbackId = String(body?.feedbackId ?? "");

    const status = ACTIONS[action];
    if (!status) return json({ ok: false, error: "invalid_action" }, 400);
    if (!UUID_RE.test(feedbackId)) return json({ ok: false, error: "invalid_input" }, 400);

    const { data, error } = await supabase.rpc("set_feedback_status", {
      p_feedback_id: feedbackId,
      p_status: status,
      p_admin_id: user.id,
    });

    if (error) {
      console.error("set_feedback_status_error", error.message);
      return json({ ok: false, error: "server_error" }, 500);
    }
    if (!data?.ok) {
      const code = data?.error ?? "server_error";
      const httpStatus = code === "not_authorized" ? 403 : code === "feedback_not_found" ? 404 : 409;
      return json({ ok: false, error: code }, httpStatus);
    }

    return json({ ok: true, ...data });
  } catch (err) {
    console.error("admin_feedback_unhandled", String(err));
    return json({ ok: false, error: "server_error" }, 500);
  }
});
