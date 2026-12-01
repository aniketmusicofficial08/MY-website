import { test } from "node:test";
import assert from "node:assert/strict";
import { required, validate } from "./release_config.mjs";
const valid = () => ({ ...Object.fromEntries(required.map((key) => [key, "synthetic-value"])),
  PRODUCTION_URL: "https://site.example.com", ADMIN_ALLOWED_ORIGINS: "https://site.example.com", ABUSE_HMAC_KEY: "x".repeat(32),
  SUPABASE_PROJECT_REF: "ynhjbeuwfbdsrmzbpeiy", SUPABASE_URL: "https://ynhjbeuwfbdsrmzbpeiy.supabase.co",
  TURNSTILE_HOSTNAMES: "site.example.com", BOOKING_FROM_EMAIL: "sender@example.com" });
test("release config checks every declared requirement", () => {
  assert.equal(validate(valid()), true);
  for (const name of required) { const env = valid(); delete env[name]; assert.throws(() => validate(env), new RegExp(name)); }
});
test("release refuses wrong target, wildcard CORS, test widget and sandbox sender", () => {
  for (const [key,value] of [["SUPABASE_PROJECT_REF","different"],["ADMIN_ALLOWED_ORIGINS","*"],
    ["PRODUCTION_URL","http://localhost"],["TURNSTILE_SITE_KEY","1x00000000000000000000AA"],["BOOKING_FROM_EMAIL","onboarding@resend.dev"]]) {
    assert.throws(() => validate({ ...valid(), [key]: value }));
  }
});
