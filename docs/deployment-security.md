# Deployment security

## Target: one route to production

```
developer ─► feature branch ─► pull request
                                    │
                          ┌─────────▼─────────┐
                          │  Security Gates   │  .github/workflows/security.yml
                          │  · repo policy    │
                          │  · resources      │
                          │  · code security  │
                          │  · booking suite  │
                          │  · header policy  │
                          └─────────┬─────────┘
                                 all pass
                                    │
                            protected `main`
                                    │
                          ┌─────────▼─────────┐
                          │ Production Deploy │  .github/workflows/production.yml
                          │  1. preflight     │
                          │  2. Supabase live?│  ── not ACTIVE ─► BLOCK
                          │  3. migrations    │
                          │  4. functions     │
                          │  5. backend smoke │  ── fail ─► STOP
                          │  6. Pages deploy  │
                          │  7. prod smoke    │  ── fail ─► rollback frontend
                          └───────────────────┘
```

Backend deploys **before** frontend, deliberately: a page that depends on a migration
or function which failed to deploy must never reach a visitor.

## Honest statement of authority

Account owners retain emergency dashboard access to GitHub, Cloudflare, Supabase and
the registrar. Nothing here cryptographically prevents a platform owner from making a
change by hand, and this document does not claim otherwise.

What the pipeline establishes is narrower and still worth having: **routine deployment
authority belongs to the pipeline.** Human credentials should be reduced to the
minimum, MFA enforced, and any out-of-band change treated as an incident to be
reconciled afterwards.

| Action | Allowed actor |
| --- | --- |
| Edit feature code | developer |
| Push feature branch | developer |
| Merge to `main` | protected process (PR + green gates + review) |
| Run tests | CI |
| Deploy production frontend | CI only |
| Deploy production backend | CI only |
| Read runtime secrets | platform runtime only |
| Administer the website | authorised admin only |
| Database administration | minimum platform administrators |

## Secret ownership

No production credential belongs in Git, JavaScript, HTML, documentation or logs.

| Secret | Lives in | Used by |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase function env | Edge Functions only |
| `RESEND_API_KEY` | Supabase function env | `create-enquiry`, `admin-booking` |
| `SUPABASE_ACCESS_TOKEN` | GitHub `production` environment | CLI deploys |
| `SUPABASE_DB_PASSWORD` | GitHub `production` environment | `supabase db push` |
| `SUPABASE_PROJECT_REF` / `SUPABASE_URL` | GitHub `production` environment | deploy + smoke |
| `CLOUDFLARE_API_TOKEN` | GitHub `production` environment | Pages deploy |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_PAGES_PROJECT` | GitHub `production` environment | Pages deploy |
| `TURNSTILE_SECRET_KEY` | Cloudflare / Supabase secret store | server-side siteverify |
| Supabase **publishable** key | `js/supabase-config.js` — safe by design | browser |

`tests/check_repo_policy.py` scans every tracked file on every run and fails the build
on a match, reporting file and line only — never the value, so CI logs never become
the leak.

## Manual configuration — none of this is active yet

Everything below must be done in a dashboard. **Do not treat any of it as LIVE until
inspected.**

### GitHub

1. **Branch protection / ruleset on `main`** — require a PR; require the five
   `Security Gates` checks; block force-push; block deletion; require conversation
   resolution; require Code Owner review (this is what activates `.github/CODEOWNERS`).
2. **`production` Environment** — add the secrets in the table above; add a required
   reviewer so a human approves each release; optionally restrict to `main`.
3. **Pin actions to commit SHAs.** `security.yml` and `production.yml` currently use
   major-version tags. Resolve and pin:
   ```
   gh api repos/actions/checkout/git/ref/tags/v4 --jq .object.sha
   gh api repos/actions/setup-node/git/ref/tags/v4 --jq .object.sha
   gh api repos/cloudflare/wrangler-action/git/ref/tags/v3 --jq .object.sha
   ```
   `cloudflare/wrangler-action` is third-party and matters most.
4. Enable secret scanning and push protection if the plan allows.

### Cloudflare — Rate Limiting

Starting values, to be tuned after watching real traffic. They are not magic numbers,
and the risk of setting them too tight is blocking a real event planner on a shared
office IP.

| Path | Limit | Action |
| --- | --- | --- |
| `/functions/v1/create-enquiry` | 5 / 10 min / IP | block |
| `/functions/v1/create-feedback` | 3 / 10 min / IP | block |
| `/functions/v1/get-availability` | 30 / min / IP | managed challenge |
| `/admin/login.html` | 5 / 15 min / IP | block |
| `/functions/v1/admin-*` | 30 / min / IP | block |
| any other dynamic path | 120 / min / IP | managed challenge |

Verify a legitimate visitor can still browse, open the booking form and submit once.

### Cloudflare — Turnstile

1. Create a widget for the production hostname; keep the **secret key server-side only**.
2. Add the widget to the booking form.
3. Verify the token server-side against `siteverify` on every submission — a widget
   without server verification provides no protection at all.
4. Extend the CSP by exactly: `script-src += https://challenges.cloudflare.com` and
   `frame-src https://challenges.cloudflare.com`.
5. Test missing, invalid, expired, reused and valid tokens.

### Cloudflare — Access, bot protection, canonical domain

- **Access** in front of `/admin/*` (or a dedicated `admin.` hostname), plus preview
  deployments so they are not publicly reachable.
- **Bot Fight Mode**: test before enabling. It can interfere with API traffic.
- **`pages.dev`**: redirect the production Pages hostname to the canonical domain, or
  put it behind Access. Otherwise it is a second public entrance that bypasses
  hostname-scoped rules.
- **Canonical origin**: `https://aniketofficialmusic.in`, with `www` and `pages.dev`
  redirecting to it, preserving path and query.

### Supabase

- Enforce MFA on the owner account and reduce human accounts to the minimum.
- Confirm `anon` has no privileges on any booking table.
- Confirm every `SECURITY DEFINER` function sets `search_path = ''` and re-checks the
  caller (the current ones do).
- Rotate `service_role` if exposure is ever suspected.

### Registrar

- MFA plus registrar lock on the domain. Domain takeover defeats every control above.

## Transition away from auto-deploy

Cloudflare Pages currently deploys on every push to `main`. That path bypasses the
gates entirely, so while it is enabled the pipeline is advisory.

**Order matters — do not disable auto-deploy first, or the site loses its deployment
path:**

1. Create the `production` environment and its secrets.
2. Run `production.yml` manually via `workflow_dispatch` and get it green end to end.
3. Confirm the deployed output matches what auto-deploy produced.
4. *Then* disable automatic deployments in Pages (Settings → Builds & deployments).
5. Enable branch protection so `main` can only move through a reviewed PR.

## Rollback

- **Frontend** — roll back to the previous Cloudflare Pages deployment. Safe and fast.
- **Backend functions** — prefer a forward fix; redeploy the previous source if needed.
- **Database** — **never rolled back automatically.** Migrations are expand/contract so
  the previous frontend keeps working against the new schema. A destructive reversal is
  reviewed and executed by a human.

Record for every release: Git commit SHA, Cloudflare deployment ID, Supabase migration
version, and deployed function versions.
