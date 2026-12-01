// Validate configuration without ever printing values. Used before any deployment step.
import assert from "node:assert/strict";
import { writeFile, mkdir } from "node:fs/promises";

export const required = ["SUPABASE_ACCESS_TOKEN", "SUPABASE_DB_PASSWORD", "SUPABASE_PROJECT_REF", "SUPABASE_URL",
  "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_PAGES_PROJECT", "PRODUCTION_URL",
  "ADMIN_ALLOWED_ORIGINS", "ABUSE_HMAC_KEY", "TURNSTILE_SECRET_KEY", "TURNSTILE_SITE_KEY", "TURNSTILE_HOSTNAMES",
  "BOOKING_FROM_EMAIL", "RESEND_API_KEY"];
export function validate(env) {
  for (const name of required) assert.ok(env[name]?.trim(), `${name}: missing`);
  const site = new URL(env.PRODUCTION_URL);
  assert.ok(site.protocol === "https:" && site.origin === env.PRODUCTION_URL && !site.hostname.endsWith(".invalid") &&
    !["localhost", "127.0.0.1"].includes(site.hostname), "PRODUCTION_URL: requires verified HTTPS origin");
  assert.equal(env.SUPABASE_PROJECT_REF, "ynhjbeuwfbdsrmzbpeiy", "SUPABASE_PROJECT_REF: unexpected target");
  assert.equal(env.SUPABASE_URL, `https://${env.SUPABASE_PROJECT_REF}.supabase.co`, "SUPABASE_URL: target mismatch");
  assert.ok(env.ABUSE_HMAC_KEY.length >= 32, "ABUSE_HMAC_KEY: too short");
  const origins = env.ADMIN_ALLOWED_ORIGINS.split(",").map((value) => value.trim());
  assert.ok(origins.includes(site.origin), "ADMIN_ALLOWED_ORIGINS: canonical origin missing");
  for (const origin of origins) {
    const url = new URL(origin);
    assert.ok(url.protocol === "https:" && url.origin === origin && !url.hostname.includes("*") &&
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "ADMIN_ALLOWED_ORIGINS: invalid origin");
  }
  assert.ok(env.TURNSTILE_HOSTNAMES.split(",").map((value) => value.trim()).includes(site.hostname), "TURNSTILE_HOSTNAMES: canonical hostname missing");
  for (const name of ["TURNSTILE_SECRET_KEY", "TURNSTILE_SITE_KEY"]) assert.ok(!/^(1x|2x|3x)0{20,}/.test(env[name]), `${name}: production test key forbidden`);
  assert.ok(!env.BOOKING_FROM_EMAIL.includes("resend.dev") && /^[^\r\n]+@[^\r\n]+\.[^\r\n]+$/.test(env.BOOKING_FROM_EMAIL), "BOOKING_FROM_EMAIL: configure verified sender");
  for (const name of required) assert.ok(!/[\r\n]/.test(env[name]), `${name}: multiline value forbidden`);
  return true;
}
if (process.argv[1]?.endsWith("release_config.mjs")) {
  try {
    validate(process.env);
    if (process.argv.includes("--write-backend-env")) {
      await mkdir("tests/.build", { recursive: true });
      const names = ["ADMIN_ALLOWED_ORIGINS", "ABUSE_HMAC_KEY", "TURNSTILE_SECRET_KEY", "TURNSTILE_HOSTNAMES", "BOOKING_FROM_EMAIL", "RESEND_API_KEY"];
      // dotenv-safe JSON quoting; file is ignored and removed by workflow even on failure.
      await writeFile("tests/.build/backend-secrets.env", "APP_ENV=production\nTURNSTILE_MODE=required\n" + names.map((name) => `${name}=${JSON.stringify(process.env[name])}`).join("\n") + "\n", { mode: 0o600 });
    }
    console.log("PASS: production configuration structure. This does not verify remote settings or sender readiness.");
  } catch (error) { console.error(`BLOCKED: ${error.message}`); process.exitCode = 2; }
}
