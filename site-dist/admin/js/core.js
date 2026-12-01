/* Shared admin runtime: Supabase client, session guard, formatting, confirm modal.
 *
 * The guard here is for user experience only. Real enforcement lives in the database
 * (RLS + SECURITY DEFINER functions) and in the Edge Functions, which re-verify the JWT
 * and admin_users membership on every request. Nothing in this file is trusted server-side.
 */
const { createClient } = window.APBSupabase;

const cfg = window.SUPABASE_CONFIG;

const storageKey = "apb-admin-auth";
try {
  window.localStorage.removeItem(storageKey);
} catch {
  // A browser that blocks local storage cannot expose the legacy session here.
}

// Password sign-in navigates between documents, so it requires working session storage.
let sessionStore;
try {
  window.sessionStorage.setItem("apb-storage-check", "1");
  window.sessionStorage.removeItem("apb-storage-check");
  sessionStore = window.sessionStorage;
} catch {
  // Keep authentication in memory and explain the browser requirement on the login page.
}
export const sessionStorageAvailable = Boolean(sessionStore);

export const supabase = createClient(cfg.url, cfg.publishableKey, {
  auth: {
    persistSession: sessionStorageAvailable,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey,
    storage: sessionStore,
  },
});

export const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

export const EVENT_TYPES = ["Weddings", "Corporate Events", "Private Parties", "Birthdays",
  "Anniversaries", "Housewarming Ceremonies", "Clubs", "Cultural Events", "Garba Night", "Special Celebrations"];

export const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const fmtEventDate = (iso) => {
  if (!iso) return "—";
  const [y, m, d] = String(iso).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

export const fmtDateTime = (ts) => {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
  }).format(new Date(ts)) + " IST";
};

export const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

export const pad = (n) => String(n).padStart(2, "0");
export const isoOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
export const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();

/* ----------------------------------------------------------------- session */

export function clearPrivateView() {
  document.querySelectorAll("[data-recent], [data-list], [data-cal-grid]").forEach((el) => {
    el.innerHTML = "";
  });
  document.querySelectorAll("[data-stat-pending], [data-stat-approved], [data-stat-upcoming], [data-stat-blocked]")
    .forEach((el) => { el.textContent = "–"; });
  document.querySelectorAll("[data-admin-email]").forEach((el) => { el.textContent = ""; });
}

let authSubscribed = false;

export async function requireAdmin() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    clearPrivateView();
    location.replace("login.html");
    return null;
  }

  // RLS only returns this row to an active admin, so an empty result means not authorized.
  const { data, error } = await supabase
    .from("admin_users")
    .select("user_id, role")
    .eq("user_id", session.user.id)
    .eq("active", true)
    .maybeSingle();

  if (error || !data) {
    clearPrivateView();
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    location.replace("login.html?denied=1");
    return null;
  }

  document.querySelectorAll("[data-admin-email]").forEach((el) => {
    el.textContent = session.user.email ?? "";
  });

  if (!authSubscribed) {
    authSubscribed = true;
    supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        clearPrivateView();
        location.replace("login.html?expired=1");
      }
    });
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) requireAdmin();
    });
  }

  return { session, user: session.user, admin: data };
}

export async function signOut(dest = "login.html") {
  clearPrivateView();
  try {
    const { error } = await supabase.auth.signOut({ scope: "global" });
    if (error) await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  } catch {
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  }
  location.replace(dest);
}

export function wireLogout() {
  document.querySelectorAll("[data-logout]").forEach((btn) => {
    btn.addEventListener("click", () => signOut());
  });
}

/* --------------------------------------------------------------- functions */

const inFlight = new Set();
export async function callFn(name, payload) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    location.replace("login.html");
    return { ok: false, error: "unauthenticated" };
  }

  const key = `${name}:${JSON.stringify(payload)}`;
  if (inFlight.has(key)) return { ok: false, error: "in_progress" };
  inFlight.add(key);
  let res;
  try {
    res = await fetch(`${cfg.functionsUrl}/${name}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.publishableKey,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    inFlight.delete(key);
    return { ok: false, error: "network_error" };
  }
  inFlight.delete(key);

  const body = await res.json().catch(() => ({}));

  if (res.status === 401) {
    clearPrivateView();
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    location.replace("login.html?expired=1");
    return { ok: false, error: "unauthenticated" };
  }

  return { ...body, ok: res.ok && body.ok === true, httpStatus: res.status };
}

export const ERROR_TEXT = {
  rate_limited: "Too many requests. Please wait before trying again.",
  idempotency_conflict: "This request changed while being retried. Refresh and try again.",
  invalid_idempotency_key: "Request tracking key was invalid. Please try again.",
  not_authorized: "You are not authorized to perform this action.",
  unauthenticated: "Your session has expired. Please sign in again.",
  origin_not_allowed: "This dashboard origin is not permitted by server CORS policy.",
  cors_not_configured: "Server CORS configuration is incomplete.",
  abuse_protection_unavailable: "Security rate limiting is temporarily unavailable.",
  challenge_required: "Please complete the verification check and try again.",
  challenge_failed: "Verification check failed. Please retry.",
  enquiry_not_found: "That enquiry no longer exists.",
  enquiry_not_pending: "This enquiry has already been actioned. Refreshing…",
  enquiry_not_approved: "This booking is not in an approved state.",
  feedback_not_found: "That feedback entry no longer exists.",
  reservation_missing: "No active reservation exists for this booking.",
  date_already_reserved: "Another booking was approved for this date first. This enquiry cannot be approved.",
  date_blocked: "That date is blocked in the calendar. Unblock it first.",
  event_date_in_past: "That event date has already passed.",
  event_date_too_far: "That event date is beyond the allowed booking window.",
  date_in_past: "You cannot block a date in the past.",
  date_reserved: "That date already has an approved booking.",
  already_blocked: "That date is already blocked.",
  not_blocked: "That date is not currently blocked.",
  invalid_action: "That action is not supported.",
  invalid_date: "Please choose a valid calendar date.",
  invalid_enquiry_id: "That enquiry reference is invalid.",
  invalid_reason: "That block reason could not be validated.",
  invalid_email: "Customer email address on this enquiry is invalid.",
  invalid_input: "One or more submitted fields are invalid.",
  payload_too_large: "Request payload exceeded the allowed size.",
  request_timeout: "Request timed out while waiting for data.",
  unsupported_media_type: "Unsupported request format.",
  network_error: "Could not reach the server. Check your connection and try again.",
  server_error: "Something went wrong. Please try again.",
};

export const errorText = (code) => ERROR_TEXT[code] ?? ERROR_TEXT.server_error;

/* ------------------------------------------------------------------ notice */

export function notice(message, kind = "info") {
  const el = document.querySelector("[data-notice]");
  if (!el) return;
  el.textContent = message || "";
  el.hidden = !message;
  el.className = "notice" + (message ? ` notice--${kind}` : "");
  if (message) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ------------------------------------------------------------------- modal */

let modalEl = null;

function ensureModal() {
  if (modalEl) return modalEl;
  modalEl = document.createElement("div");
  modalEl.className = "modal";
  modalEl.hidden = true;
  modalEl.setAttribute("role", "dialog");
  modalEl.setAttribute("aria-modal", "true");
  modalEl.innerHTML = `
    <div class="modal__card">
      <h2 data-modal-title></h2>
      <dl class="modal__summary" data-modal-summary></dl>
      <div class="modal__body" data-modal-body></div>
      <div class="modal__actions">
        <button class="btn btn--outline" type="button" data-modal-cancel>Cancel</button>
        <button class="btn btn--gold" type="button" data-modal-confirm></button>
      </div>
    </div>`;
  document.body.appendChild(modalEl);
  return modalEl;
}

/** Two-step confirmation. Resolves true only when the confirm button is pressed. */
export function confirmModal({ title, summary = [], body = "", confirmLabel = "Confirm", danger = false }) {
  const modal = ensureModal();
  const previouslyFocused = document.activeElement;

  modal.querySelector("[data-modal-title]").textContent = title;
  modal.querySelector("[data-modal-summary]").innerHTML = summary
    .map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`)
    .join("");
  modal.querySelector("[data-modal-summary]").hidden = summary.length === 0;
  modal.querySelector("[data-modal-body]").innerHTML = body;

  const confirmBtn = modal.querySelector("[data-modal-confirm]");
  const cancelBtn = modal.querySelector("[data-modal-cancel]");
  confirmBtn.textContent = confirmLabel;
  confirmBtn.className = `btn ${danger ? "btn--danger" : "btn--gold"}`;

  modal.hidden = false;
  confirmBtn.focus();

  return new Promise((resolve) => {
    const close = (result) => {
      modal.hidden = true;
      confirmBtn.removeEventListener("click", onConfirm);
      cancelBtn.removeEventListener("click", onCancel);
      modal.removeEventListener("pointerdown", onBackdrop);
      document.removeEventListener("keydown", onKey);
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
      resolve(result);
    };
    const onConfirm = () => close(true);
    const onCancel = () => close(false);
    const onBackdrop = (event) => { if (event.target === modal) close(false); };
    const onKey = (event) => {
      if (event.key === "Escape") close(false);
      if (event.key === "Tab") {
        const focusables = Array.from(
          modal.querySelectorAll(".modal__card button:not(:disabled), .modal__card select:not(:disabled), .modal__card input:not(:disabled), .modal__card a[href]"),
        );
        if (!focusables.length) return;
        event.preventDefault();
        const index = focusables.indexOf(document.activeElement);
        const nextIndex = event.shiftKey
          ? (index <= 0 ? focusables.length - 1 : index - 1)
          : (index < 0 || index >= focusables.length - 1 ? 0 : index + 1);
        focusables[nextIndex].focus();
      }
    };

    confirmBtn.addEventListener("click", onConfirm);
    cancelBtn.addEventListener("click", onCancel);
    modal.addEventListener("pointerdown", onBackdrop);
    document.addEventListener("keydown", onKey);
  });
}

/* --------------------------------------------------------------- nav badge */

export async function refreshPendingBadge() {
  const badge = document.querySelector("[data-pending-count]");
  if (!badge) return;
  const { count } = await supabase
    .from("booking_enquiries")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  badge.textContent = String(count ?? 0);
  badge.hidden = !count;
}
