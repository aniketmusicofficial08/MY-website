# Security architecture

No website can be made unhackable. The goal here is narrower and achievable: make the
site **zero-trust, fail-closed, least-privilege and auditable**, so that a failure in
any one layer does not expose the database, and so that abuse costs an attacker more
than it costs the site.

Status vocabulary used throughout, kept strict on purpose:

| Term | Meaning |
| --- | --- |
| **IMPLEMENTED** | The control exists in this repository. |
| **VERIFIED** | A test has actually exercised it and proved the behaviour. |
| **LIVE** | The production configuration has been inspected and confirmed active. |

A control is never described as LIVE because the code for it exists.

---

## 1. Trust boundaries

```
 UNTRUSTED                    SEMI-TRUSTED                 TRUSTED
 ─────────                    ────────────                 ───────
 visitor browser   ──────►    Cloudflare edge   ──────►    Supabase Edge Function
 (all input is             (WAF, bot, rate limit,       (re-validates everything,
  hostile until             security headers)            holds service_role)
  proven otherwise)                                              │
                                                                 ▼
                                                          Postgres + RLS
                                                          (deny by default)
```

The single most important rule: **the browser is never a security boundary.** Client
validation exists for user experience. Every rule it enforces is enforced again in the
Edge Function, and the ones that matter are enforced a third time as database CHECK
constraints. The booking `message` limit is the worked example — browser `maxlength`,
Edge Function length check, and a `char_length` CHECK, all set to 2000.

## 2. Attack surface inventory

| Surface | Trust | Principal threat | Control | Status |
| --- | --- | --- | --- | --- |
| `index.html`, `feedback.html`, SEO page | Public | XSS, clickjacking | CSP, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, no inline script | VERIFIED locally |
| Client JS (`js/*.js`) | Public | DOM XSS | No `eval`/`new Function`/`document.write`/`outerHTML`/`insertAdjacentHTML`; gate blocks reintroduction | VERIFIED |
| `create-enquiry` | Public, unauthenticated | Booking spam, oversized payload, injection | Honeypot, 16 KB body cap, full server revalidation, event-type allow-list, availability re-check in RPC | VERIFIED (36 cases) |
| `create-enquiry` | Public | **Flooding — no rate limit** | **MISSING** | See §6 |
| `get-availability` | Public, unauthenticated | Scraping, DB load | Explicit projection (date+status only), 400-day range cap, `Cache-Control: no-store` | IMPLEMENTED |
| `admin-booking` / `-calendar` / `-feedback` | Admin only | Privilege escalation | JWT verified server-side → `admin_users` re-check → SECURITY DEFINER RPC checks admin a third time | IMPLEMENTED; boundary VERIFIED |
| Admin pages | Admin only | Unauthenticated data access | `requireAdmin()` redirect, RLS returns nothing to non-admins, `no-store`, `noindex` | VERIFIED (fails closed) |
| Postgres | Server only | RLS bypass, IDOR | `anon` holds **zero** privileges on every booking table; `authenticated` gets SELECT narrowed to admins | IMPLEMENTED, live test blocked |
| `service_role` key | Secret | Credential leak | Only ever `Deno.env.get()` server-side; secret gate scans every tracked file | VERIFIED |
| Supabase publishable key | Public by design | — | Anon role has no RLS grants, so the key alone grants nothing | VERIFIED |
| GitHub Actions | Deployment | Supply-chain, token theft | `permissions: contents: read`, `persist-credentials: false`, no `pull_request_target` | IMPLEMENTED |
| jsDelivr `supabase-js` (admin only) | Third party | Supply-chain compromise | Isolated to `/admin/*` CSP; public pages allow **no** external script origin | IMPLEMENTED — see §7 |
| Raw media originals | Repo hygiene | 143 MB into deployment history | `.gitignore` + policy gate blocks new additions | VERIFIED |

## 3. Content-Security-Policy

The policy is derived from what the site actually loads, not from a template. Verified
inputs that make a strict policy possible:

- zero inline `<script>` blocks (`application/ld+json` is data, not executed)
- zero inline event handlers
- zero inline `style=` attributes and zero `<style>` blocks
- JS only touches CSSOM (`element.style.setProperty`), which CSP does not govern

Because of that, **neither `'unsafe-inline'` nor `'unsafe-eval'` is needed anywhere.**

One refactor was required to reach this: `admin/js/app.js` injected
`<div class="field" style="margin-top:1rem">` at runtime, which would have forced
`'unsafe-inline'` in `style-src`. It now uses a `.field--modal` class. The correct
response to a CSP violation is to fix the code, not to widen the policy —
`tests/check_headers.py` enforces that by failing the build if `'unsafe-inline'`,
`'unsafe-eval'` or a wildcard source ever appears.

Public pages and `/admin/*` get **different** policies. Only admin may load a
third-party script (`cdn.jsdelivr.net`), so the public site allows no external script
origin at all.

Verified on all four page types with zero violations: CSS applied, JS executed, CSSOM
writes still permitted, video modal / lightbox / rails / booking validation all
functional.

## 4. Booking validation contract

Authoritative limits, enforced at every layer:

| Field | Browser | Edge Function | Database |
| --- | --- | --- | --- |
| name | `maxlength=120` | 2–120 | CHECK 2–120 |
| phone | `maxlength=32` | 6–32 + charset | CHECK 6–32 |
| email | `maxlength=254` | ≤254 + format | CHECK format + ≤254 |
| eventType | 10-item select | 10-item allow-list | CHECK constraint |
| eventDate | picker | regex + round-trip + not past (IST) | not past, ≤ +730 days |
| location | `maxlength=200` | 2–200 | CHECK 2–200 |
| message | `maxlength=2000` | 1–2000, **no truncation** | CHECK 1–2000 |

The message rule was a real defect: `cleanMultiline` sliced to 2000 *before* the length
check ran, making the `> 2000` branch unreachable, so an API client's excess text was
silently discarded. Fixed, and pinned by tests that fail if it regresses.

## 5. Fail-closed request path

```
request
  │
  ├─ method not POST/OPTIONS ─────────► 405
  ├─ body > 16 KB ────────────────────► 413
  ├─ malformed JSON ──────────────────► 400 invalid_json
  ├─ honeypot filled ─────────────────► 200 {ok:true, enquiryId:null}   (bot learns nothing)
  ├─ field fails validation ──────────► 400 {ok:false, error, field}
  ├─ date unavailable (re-checked) ───► 409 date_unavailable
  └─ all pass ────────────────────────► insert, 200 {ok:true, enquiryId}
```

Every failure short-circuits before the next layer is reached. Error responses carry a
stable machine-readable code and never a stack trace, SQL, schema, internal path or
environment value.

## 6. Known gaps — deliberately not claimed as protected

These are real and currently **MISSING**, listed so nobody mistakes this document for
a clean bill of health:

| Gap | Severity | Why it matters | Fix |
| --- | --- | --- | --- |
| No rate limiting anywhere | **P1** | `create-enquiry` performs a duplicate-check query *and* an RPC per request. An unthrottled attacker converts that into database load. | Cloudflare Rate Limiting rules — see `deployment-security.md` |
| No Turnstile on booking | **P1** | Automated booking spam is currently trivial. Only a honeypot stands in the way. | Turnstile widget + **server-side** siteverify. A widget alone proves nothing. |
| No `_headers` in production | **P1 → resolved in repo** | Without it there is no CSP at all. | `_headers` now exists; becomes LIVE only on deploy |
| Wildcard CORS on admin endpoints | P2 | `Access-Control-Allow-Origin: *` is broader than needed. Auth is a Bearer token so CSRF is not directly exploitable, but the permissiveness is unnecessary. | Origin allow-list including localhost for development |
| No `Content-Type` enforcement | P2 | Permits `text/plain` simple requests, which skip CORS preflight. | Require `application/json` on mutations |
| No unknown-field rejection | P3 | Fields are read explicitly so mass-assignment is not possible today, but a strict schema is more durable. | Reject unexpected keys with 400 |
| jsDelivr import without SRI | P2 | A compromised CDN response would execute in an authenticated admin session. ESM imports cannot carry SRI. | Vendor `supabase-js` locally and serve it same-origin |
| Pre-existing raw originals in history | P3 | 16 files, ~100 MB, already committed before the ignore rule. | Removing them rewrites history — a separate, explicit decision |

## 7. Admin defence in depth

```
/admin/*
   │
   ├─ Cloudflare Access ......... NOT CONFIGURED (manual, see deployment-security.md)
   ├─ requireAdmin() redirect ... VERIFIED — all 5 protected pages redirect, 0 rows leaked
   ├─ Supabase Auth session ..... IMPLEMENTED
   ├─ admin_users membership .... IMPLEMENTED (RLS returns the row only to an active admin)
   ├─ Edge Function re-check .... IMPLEMENTED (JWT verified, membership re-read)
   └─ SECURITY DEFINER RPC ...... IMPLEMENTED (checks admin a third time)
```

Failure at any level denies. The frontend redirect is **user experience, not
security** — the real enforcement is that RLS returns nothing and the Edge Functions
reject the request.

Verified without credentials: unauthenticated visits to all five protected pages
redirect to `login.html` with zero rows rendered, no admin email exposed and no tokens
in browser storage. This holds even with the backend unreachable, which is the correct
direction to fail.

## 8. What has never been verified

- Live RLS enforcement, migration state and the Garba CHECK constraint — the Supabase
  project has been INACTIVE throughout, so its hostname does not resolve.
- Authenticated admin login and the approve/deny/calendar flows — no test-admin
  credentials exist, and creating one or resetting a password was out of scope.
- Every Cloudflare control (WAF, rate limiting, Access, Turnstile, bot protection,
  `pages.dev` handling) — none are configured yet.
- Pixel-level rendering — the browser pane never composited, so no screenshots exist.
