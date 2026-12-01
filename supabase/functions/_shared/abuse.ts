import type { SupabaseClient } from "npm:@supabase/supabase-js@2.115.0";
import { RequestError } from "./http.ts";

export async function throttle(client: SupabaseClient, scope: string, identity: string): Promise<void> {
  const secret = Deno.env.get("ABUSE_HMAC_KEY");
  if (!secret || secret.length < 32) throw new RequestError(503, "abuse_protection_unavailable");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${scope}:${identity}`));
  const bucket = Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const { data, error } = await client.rpc("consume_request_limit", { p_scope: scope, p_identity: bucket });
  if (error || !data || typeof data.allowed !== "boolean") throw new RequestError(503, "abuse_protection_unavailable");
  if (!data.allowed) throw new RequestError(429, "rate_limited", Math.max(1, Number(data.retry_after) || 60));
}

export async function verifyChallenge(token: unknown, action: string): Promise<void> {
  // The only bypass requires BOTH an explicit development environment and a loopback backend.
  if (Deno.env.get("APP_ENV") === "development" &&
    Deno.env.get("TURNSTILE_MODE") === "disabled" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(Deno.env.get("SUPABASE_URL") ?? "https://invalid").hostname)) return;
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  const hostnames = (Deno.env.get("TURNSTILE_HOSTNAMES") ?? "").split(",").map((value) => value.trim());
  if (!secret || !hostnames.length || hostnames.some((host) => !/^[a-z0-9.-]+$/.test(host))) {
    throw new RequestError(503, "challenge_not_configured");
  }
  if (Deno.env.get("APP_ENV") !== "development" && /^(1x|2x|3x)0{20,}/.test(secret)) {
    throw new RequestError(503, "challenge_not_configured");
  }
  if (typeof token !== "string" || token.length < 1 || token.length > 2048) throw new RequestError(400, "challenge_required");
  let result: { success?: boolean; hostname?: string; action?: string; challenge_ts?: string };
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }), signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("provider_unavailable");
    result = await response.json();
  } catch { throw new RequestError(503, "challenge_unavailable"); }
  const age = Date.now() - Date.parse(result.challenge_ts ?? "");
  if (result.success !== true || !hostnames.includes(result.hostname ?? "") || result.action !== action ||
    !Number.isFinite(age) || age < -30_000 || age > 300_000) throw new RequestError(400, "challenge_failed");
}
