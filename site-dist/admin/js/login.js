/* Admin sign-in. Authentication is performed by Supabase Auth — this file never
 * compares passwords, never stores credentials, and never decides authorization itself.
 * Authorization is confirmed by reading admin_users, which RLS exposes only to admins. */
import { supabase, notice, signOut } from "./core.js";

const form = document.querySelector("[data-login-form]");
const submit = form.querySelector('button[type="submit"]');

const params = new URLSearchParams(location.search);
if (params.has("denied")) {
  notice("That account is not authorized to use the admin dashboard.", "error");
} else if (params.has("expired")) {
  notice("Your session has expired. Please sign in again.", "info");
}

// Already signed in and authorized? Skip the form.
(async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  const { data, error } = await supabase
    .from("admin_users").select("user_id").eq("user_id", session.user.id).maybeSingle();
  if (!error && data) {
    location.replace("index.html");
  } else {
    await signOut(null, "local");
    notice("That account is not authorized to use the admin dashboard.", "error");
  }
})().catch(() => notice("Could not check your session. Please sign in again.", "error"));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submit.disabled) return;

  const email = form.querySelector('[name="email"]').value.trim().toLowerCase();
  const passwordInput = form.querySelector('[name="password"]');
  const password = passwordInput.value;

  if (!email || !password) {
    notice("Enter your email and password.", "error");
    return;
  }

  submit.disabled = true;
  submit.textContent = "Signing in…";
  notice("");

  let authenticated = false;
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data?.session) {
      notice("Incorrect email or password.", "error");
      return;
    }
    authenticated = true;

    // Authenticated — now check authorization.
    const { data: admin, error: adminError } = await supabase
      .from("admin_users").select("user_id").eq("user_id", data.session.user.id).maybeSingle();

    if (adminError || !admin) {
      await signOut(null, "local");
      notice("That account is not authorized to use the admin dashboard.", "error");
      return;
    }

    location.replace("index.html");
  } catch {
    if (authenticated) await signOut(null, "local");
    notice("Could not complete sign-in. Please try again.", "error");
  } finally {
    passwordInput.value = "";
    submit.disabled = false;
    submit.textContent = "Sign In";
  }
});

// A failed module or local SDK load leaves the native submit button disabled.
submit.disabled = false;
document.querySelector("[data-login-loading]").hidden = true;
