/* Admin sign-in. Authentication is performed by Supabase Auth — this file never
 * compares passwords, never stores credentials, and never decides authorization itself.
 * Authorization is confirmed by reading admin_users, which RLS exposes only to admins. */
import { supabase, notice, sessionStorageAvailable } from "./core.js";

const form = document.querySelector("[data-login-form]");
const emailInput = form.querySelector('[name="email"]');
const passwordInput = form.querySelector('[name="password"]');
const submit = form.querySelector('button[type="submit"]');
submit.disabled = !sessionStorageAvailable;

const params = new URLSearchParams(location.search);
if (!sessionStorageAvailable) {
  notice("Allow session storage in this browser to sign in.", "error");
} else if (params.has("denied")) {
  notice("That account is not authorized to use the admin dashboard.", "error");
} else if (params.has("expired")) {
  notice("Your session has expired. Please sign in again.", "info");
}

// Already signed in and authorized? Skip the form.
(async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  const { data, error } = await supabase
    .from("admin_users").select("user_id").eq("user_id", session.user.id).eq("active", true).maybeSingle();
  if (!error && data) location.replace("index.html");
})();

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submit.disabled) return;

  const email = emailInput.value.trim().toLowerCase();
  const password = passwordInput.value;

  if (!email || !password) {
    notice("Enter your email and password.", "error");
    return;
  }

  submit.disabled = true;
  submit.textContent = "Signing in…";
  notice("");

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data?.session) {
      notice("Incorrect email or password.", "error");
      return;
    }

    // Authenticated — now check authorization.
    const { data: admin, error: adminError } = await supabase
      .from("admin_users").select("user_id").eq("user_id", data.session.user.id).eq("active", true).maybeSingle();

    if (adminError) {
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      notice("Could not verify admin permissions right now. Please try again.", "error");
      return;
    }

    if (!admin) {
      await supabase.auth.signOut({ scope: "local" }).catch(() => {});
      notice("That account is not authorized to use the admin dashboard.", "error");
      return;
    }

    location.replace("index.html");
  } finally {
    passwordInput.value = "";
    submit.disabled = false;
    submit.textContent = "Sign In";
  }
});
