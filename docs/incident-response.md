# Incident response

Every playbook follows the same shape:

```
DETECT ─► CONTAIN ─► ROTATE ─► RECOVER ─► VERIFY ─► DOCUMENT
```

Contain before investigating. A live credential leak gets worse while it is being
analysed.

---

## 1. Secret leaked (service_role, Resend, Cloudflare or Supabase token)

**Severity: P0.**

- **Detect** — `tests/check_repo_policy.py` failing; a GitHub secret-scanning alert;
  unexpected Supabase or Resend usage.
- **Contain** — rotate immediately. Do not wait to determine blast radius; assume the
  credential is public the moment it touches a commit, a log or a screen share.
- **Rotate**
  - `service_role`: Supabase → Settings → API → roll the key, then update the Edge
    Function environment.
  - `RESEND_API_KEY`: revoke in Resend, issue a new one, update function env.
  - Cloudflare / Supabase deploy tokens: revoke, reissue scoped, update the GitHub
    `production` environment.
- **Recover** — removing the secret from `HEAD` is not enough; it remains in history.
  Either rewrite history (coordinated, force-push, everyone re-clones) or treat the
  key as permanently burned. Rotation is almost always the cheaper path.
- **Verify** — policy gate green; old credential rejected; new one works.
- **Document** — what leaked, when, where, what was rotated.

## 2. Admin account compromised

**Severity: P0.**

- **Detect** — approvals or denials nobody recognises; `booking_audit_log` entries with
  an unexpected `admin_user_id`; Cloudflare Access logs from an unfamiliar location.
- **Contain** — set `active = false` in `admin_users` for that user. That single change
  cuts them off at RLS, at the Edge Function membership check and at the RPC layer
  simultaneously, without deleting anything.
- **Rotate** — password reset, revoke sessions, enforce MFA, review Cloudflare Access
  policy membership.
- **Recover** — read `booking_audit_log` to enumerate every action taken. Restore
  booking state deliberately; **do not** bulk-delete records, because genuine customer
  bookings will be interleaved with any malicious ones.
- **Verify** — the account is denied; audit log reviewed end to end.

## 3. Booking spam / bot flood

**Severity: P1 — the most likely incident, because no rate limiting exists yet.**

- **Detect** — a surge of `pending` enquiries; Supabase function invocation spike;
  Cloudflare traffic anomaly.
- **Contain** — enable or tighten the Cloudflare Rate Limiting rule on
  `/functions/v1/create-enquiry`; if severe, apply a temporary managed challenge to
  that path.
- **Recover** — delete only records that are provably synthetic. Match on the honeypot
  field, obviously fake values, or a tight burst window from one source. Never mass
  delete by date range alone — real bookings live in the same table.
- **Prevent** — this is exactly what Turnstile plus rate limiting exist to stop. See
  `deployment-security.md`.
- **Verify** — spam stops; a genuine booking still succeeds end to end.

## 4. DDoS or traffic surge

**Severity: P1.**

- **Detect** — Cloudflare analytics; elevated 5xx; slow availability responses.
- **Contain** — Cloudflare "Under Attack" mode; tighten rate limits; confirm media is
  served from the CDN and never proxied through Supabase.
- **Recover** — return to normal security level once the surge subsides; review which
  rule would have absorbed it automatically.

## 5. Supabase outage or project paused

**Severity: P1.** *This has already happened during hardening work.*

- **Detect** — `nslookup <ref>.supabase.co` returns NXDOMAIN; Edge Functions return
  `000`; the booking calendar shows "Could not load availability".
- **Impact, measured** — with the backend down the date picker renders **0 of 31 days
  selectable** and submission returns "We could not reach the server." The frontend
  degrades cleanly with no crash, no infinite spinner and no locked button — but **no
  booking can be taken.**
- **Contain** — restore the project from the Supabase dashboard (Project → Restore).
  A paused free-tier project has its DNS withdrawn, which is why nothing resolves.
- **Verify** — DNS resolves, `select 1` succeeds, `get-availability` returns
  `{"ok":true}`, then re-run the booking flow.
- **Prevent** — `production.yml` blocks deployment when Supabase is unreachable, so a
  frontend is never shipped against a dead backend.

## 6. Bad deployment

**Severity: P1.**

- **Detect** — post-deploy smoke fails; 5xx spike; visual regression.
- **Contain** — roll back to the previous Cloudflare Pages deployment.
- **Recover** — forward-fix behind the gates. **Never roll the database back
  automatically** — migrations are expand/contract, so the previous frontend continues
  to work against the newer schema.
- **Verify** — smoke tests green; correct commit live.

## 7. Malicious commit or compromised GitHub Actions

**Severity: P0.**

- **Detect** — a workflow change nobody authored; an unfamiliar action or a changed
  action SHA; a run requesting unexpected permissions.
- **Contain** — disable Actions for the repository; revoke the `production`
  environment secrets; freeze `main`.
- **Rotate** — every secret the workflow could read: Cloudflare token, Supabase access
  token and DB password.
- **Recover** — audit the diff of `.github/`, restore from a known-good commit, pin all
  third-party actions to commit SHAs before re-enabling.
- **Prevent** — `permissions: contents: read`, `persist-credentials: false`, no
  `pull_request_target`, CODEOWNERS review on `.github/`.

## 8. Cloudflare outage

**Severity: P2.** Little direct action is available. Confirm it is upstream via
Cloudflare status, avoid DNS changes during the incident, and communicate rather than
attempting a risky emergency migration.

---

## Contact and escalation

Public contact details live on the site. For a security incident, prefer a channel
that is not the public booking form:

- Owner: `aniketmusicofficial08@gmail.com` (also the admin allow-list identity)
- Platform dashboards: GitHub, Cloudflare, Supabase, domain registrar

Never paste a credential into an email, a chat message or an issue while responding.
