# Handoff — "Live, in every frame" redesign

## State

| | |
| --- | --- |
| **Branch** | `redesign/live-in-every-frame` |
| **Branched from** | `5182570404a20525c9dbea9553f65f5487f33ecf` on `main` |
| **`main`** | untouched, still at `5182570` |
| **`origin/main`** | `dc7db806049001912ae27631faf7bba6c95e52d5` — four local commits remain unpushed |
| **Pushed** | no. This mission authorised local redesign and validation only. |
| **CI / production workflow** | NOT RUN. `.github/workflows/` has still never reached the remote. |

Preview: `python tests/serve_with_headers.py 4176`, then
`http://127.0.0.1:4176/`. That server applies the repository `_headers`, so the
production CSP and security headers are live locally.

## Design direction

Three directions were considered against the real photography and logo:

1. **Concert poster** — heavy condensed type, high-contrast duotones, ticket-stub
   motifs. Rejected: the supplied photographs are warm, candid and mixed in
   quality; a poster treatment fights them.
2. **Quiet editorial monograph** — near-white, wide margins, small type,
   photography as inset plates. Rejected: too still for a live act, and it buries
   the booking action.
3. **"Live, in every frame"** — chosen. An oversized editorial nameplate over
   full-bleed stage photography, an ivory-dominant page interrupted by charcoal
   media bands, and copper as the single working accent.

The motif is **the frame**: a copper corner bracket that holds each piece of real
photography the way a proscenium holds a stage, plus a ticked baseline strip that
reads as a waveform ruler and marks the start of each band. That is the entire
decorative vocabulary — no glass, no gradients beyond image veils, no icon
clutter.

The clearest structural change from the previous build is the **inversion**: the
old page was dark-dominant with ivory interludes, so photographs read as more
dark cards on a dark page. This one is ivory-dominant, and charcoal is used
deliberately for media, which makes the photography read as lit.

## What changed structurally

| Area | Before | After |
| --- | --- | --- |
| Hero | Centred stack on a full-bleed photo | Bottom-anchored editorial nameplate, focal point moved into the clear right-hand column, facts + actions bar on a rule |
| Performances | One "reel" card and a 4-item rail | **Three named formations** — On Stage, Solo, Aniket Patel & Band — each with its own rail, count and independently wired controls, plus an "archive" rail |
| Media coverage | 4 of 13 performance videos used | **13 of 13**. The 9 `assets/media/videos/rail/*` files were orphaned by the previous rebuild |
| Photographs | Scattered across sections | One contact-sheet archive with an uneven, deliberate grid |
| Events | Absent | A numbered services list built from the real booking allow-list, with an enquiry path |
| Mood selector / story chapters | Present | Removed — they duplicated the repertoire copy without adding booking value |
| Custom cursor | Present | **Removed** (the brief prohibits cursor replacement) |
| Scroll indicator | Floating waveform pill | A 2px copper progress rule at the top of the viewport |

### Performance classification — recovered, not invented

The Stage / Solo / Band split and every label were recovered from
`git show 4aa67ca:index.html`, not guessed:

- **On Stage** — `performance-01`, `performance-02`, `rail/performance-01`
- **Solo** — `rail/performance-05`, `rail/performance-07`, `performance-04`, `rail/performance-04`, `rail/performance-08`
- **Aniket Patel & Band** — `performance-03`, `rail/performance-02`, `rail/performance-03`
- **Archive** — `rail/performance-06`, `rail/performance-09`. These two appeared
  only in v4's generic 13-item rail and were never assigned a formation, so they
  are shown under their original labels rather than sorted by guesswork.

Photograph formations (`stage` / `solo` / `group`) are preserved on
`data-formation`. The lightbox groups the archive as one set so all six are
navigable — the classification is kept as data and in the captions.

## Issue ledger

All found by browser inspection or measurement, all fixed and re-verified.

| ID | Sev | Issue | Fix | Verified |
| --- | --- | --- | --- | --- |
| R1 | High | Calendar built its month grid by interpolating the availability endpoint's `status` into an HTML string | `js/booking.js` — DOM APIs (`createElement`/`replaceChildren`), `status` validated against a closed set at both ingestion and sink, unknown values fail closed to `blocked` | Hostile payload served from a stub: 9 injected days coerced to `blocked`, `__injected=false`, 0 `.pwn` nodes, 0 stray `<img>`, `not-a-date` rejected, no hostile day bookable |
| R2 | High | 66px horizontal overflow on both secondary pages | `.footer__grid > * { min-width: 0 }` — a grid item's automatic minimum is min-content, and one long footer string was widening the track past the shell | `docOverflow` 0 at all six breakpoints on both pages |
| R3 | High | Mobile menu had no visible close control — the toggle painted under the drawer | `.nav-toggle` given `position: relative; z-index: 100`, plus ink for the open ivory state | `elementFromPoint` at the toggle's centre now returns the toggle |
| R4 | Med | 4 performance rails all wired to the first pair of arrows | `js/gallery.js` matches rails to controls by name; arrows disable at the ends | 4 rails, independent; 5-item rail scrolls, 3- and 2-item rails fill and correctly disable |
| R5 | Med | Rails never scrolled — `minmax(200px, …)` let 5 tracks shrink to fit | Single-value `grid-auto-columns` pins the track width | `canScroll: true` on the solo rail, `moved: true` |
| R6 | Med | 26 of 26 `<img>` intrinsic dimensions on the homepage were wrong (guessed at generation) | Every `width`/`height` rewritten from the file's real size | CLS 0.036 home / 0.003 feedback / 0.067 local |
| R7 | Med | Artist section used `aniket-profile-*`, a **square avatar crop**, forced into a 4:5 box — an extreme face close-up | Swapped to `aniket-portrait-895.webp` (895×1280) with a matching `7/10` frame, so the photograph is uncropped | Screenshot `after/A-artist.png` |
| R8 | Med | Events aside forced a 4:3 landscape file into a 4:5 portrait box | `aspect-ratio: 4/3` | Screenshot `after/A-events.png` |
| R9 | Med | Hero nameplate crossed the subject's eyes | Masthead scale pulled back to `clamp(3rem, 10.4vw, 11.6rem)`; focal point moved to `34% 17%` | Screenshot `after/A-hero.png` |
| R10 | Med | Sticky booking pill covered the hero's "Watch Live" on mobile | `.arrival__bar` reserves 96px under 840px | `overlapsPill: false` on both hero buttons |
| R11 | Med | 2-item rail and the archive grid's last row left dead gaps | `:not(:has(> :nth-child(3)))` halves; final photo pair widened to span 2 | Screenshots |
| R12 | Med | Booking stepper never lit up — markup used `.planner-step-indicator`, while the CSS item rules **and** `js/booking.js` both expected `[data-planner-steps] .step-pip` | Markup repaired to what both already expected; the unused `.planner-step-indicator` rules retired | Live: `{count: 5, active: 3, complete: 2}` |
| R13 | Med | Secondary nav had a duplicate "Performances" and four dead cross-page anchors | Navs rebuilt to match the homepage; every anchor re-pointed | All 6 cross-page anchors resolve; 0 dead in-page links |
| R14 | Low | Footer links 21px tall, under the WCAG 2.2 SC 2.5.8 minimum | `.footer__grid a { padding: 5px 0 }` | 0 sub-24 targets on home and feedback |
| R15 | Low | Feedback posters generated without intrinsic size | `js/feedback.js` sets 720×1280 | `imgsNoDims` 0, CLS 0 |
| R16 | Low | Secondary pages still requested Cormorant Garamond, unused by the new system | One font request across the site: Playfair Display, Barlow Condensed, DM Sans | Single `family=` string sitewide |

## Test results

| Check | Result | Command / evidence |
| --- | --- | --- |
| Repository policy | **PASS** | `python tests/check_repo_policy.py` |
| Resource integrity | **PASS** | `python tests/check_resources.py` |
| Static code security | **PASS** (10 pre-existing P2 warnings) | `python tests/check_code_security.py` |
| Security headers | **PASS** | `python tests/check_headers.py` |
| Booking contract | **PASS 36/36** | `node --experimental-strip-types tests/create-enquiry.test.mjs` |
| JS syntax | **PASS** 11/11 | `node --check` |
| Calendar-sink regression | **PASS**, and proven to bite | Added to `check_code_security.py`; reintroducing `innerHTML` produced 2 blocking findings |
| Breakpoints | **PASS 18/18** | 3 pages × 1920/1440/1024/768/390/360 — 0 overflow, 0 clipped, 0 broken, 0 console errors |
| Interactions | **PASS** | anchors, header state, 4 rails, lightbox (6 photos, arrows, Escape, focus restore), video modal (src cleared on close), mobile menu (dialog role, inert background, Tab containment, focus restore) |
| Reduced motion | **PASS** | 17/17 reveals shown, all transitions `0s`, `scroll-behavior: auto`, ruler hidden, hero image untransformed, no cursor element |
| Accessibility | **PASS** | one `h1` per page, no heading skips, 0 images without alt, 0 nameless controls, all sections labelled, skip link resolves, focus ring `2px solid copper` |
| Chromium | tested (headless Chrome 152 over CDP) | — |
| Firefox / WebKit | **NOT RUN** — not available on this machine | — |

### Booking, reported separately

- **Frontend stubs — PASS.** Validation blocks with 0 network calls; happy path
  returns the exact contract payload; 409 clears the date and reopens the picker;
  500 shows the server message and re-enables submit; a network failure shows the
  connection message **and retains the user's input**.
- **Backend integration — PASS, local only.** `tests/create-enquiry.test.mjs`
  runs the real Edge Function source in-process: 36/36.
- **Live verification — NOT RUN.** No enquiry was submitted to production. The
  CDP network log shows **0 POSTs** to `supabase.co` across every run; the only
  live calls were read-only `GET /get-availability`, which returned
  `{"ok":true,…}`. **Real database writes: 0. Emails sent: 0.**

## Security

**Fixed:** the calendar sink (R1) — the one finding the brief named as unsafe.
Public scripts now contain **zero** `innerHTML` assignments, enforced by a gate.

**Verified unchanged:** RLS is `enable` + `force` on all five tables with hard
`revoke` for `anon` and `authenticated`; the service-role key is read only from
`Deno.env` server-side; the CSP needs neither `unsafe-inline` nor `unsafe-eval`
(0 inline scripts, styles, style attributes or handlers across all 9 HTML files);
every external origin in the source is covered by the policy.

**Open, unchanged, and not claimed as fixed:**

- *Admin wildcard CORS* (P2). Investigated, not changed: a correct origin
  allow-list needs the production domain, which is not known, and inventing one
  would be worse than the current state. Admin auth is a server-verified Bearer
  token, so CORS is not the authorisation boundary — but the permissiveness is
  still unnecessary. Blocked on the domain decision.
- *No `Content-Type` enforcement* on the six Edge Functions (P2, 6 warnings).
- *No rate limiting, no Turnstile* (P1 in `docs/security-architecture.md`).
- *jsDelivr import without SRI* in admin (P2).
- *Raw originals in git history* (P3).

The 10 warnings the gate prints are these, itemised. This was a code and
configuration review against the project's own gates — **not** a penetration
test, and no certification is claimed.

## Performance (local, headless Chrome 152, no throttling)

| Page | Requests | Transfer | Images | FCP | CLS |
| --- | --- | --- | --- | --- | --- |
| Home | 17 | 554 KB | 392 KB / 4 | 456 ms | **0.036** |
| Feedback | 15 | 206 KB | 144 KB / 5 | 156 ms | **0.003** |
| Ahmedabad | 13 | 566 KB | 450 KB / 4 | 156 ms | **0.067** |

These are local numbers on an unthrottled desktop. They do **not** establish
field LCP, INP or CLS at the 75th percentile, and no Lighthouse run was made.

## Remaining work

1. **Not committed at the time of writing** — see the commit below.
2. **Domain-dependent configuration**, unchanged and still open: absolute
   `og:url` / `og:image`, `sitemap.xml`, and the admin CORS allow-list all need a
   verified production domain. `robots.txt` already records the sitemap deferral.
3. **`BOOKING_FROM_EMAIL` / `RESEND_API_KEY`** are unset locally; the function
   degrades to `not_configured` and a Resend sandbox sender. Existence not
   verified in the production environment.
4. **Eight orphaned legacy files** (~2,674 lines) — `css/feedback.css`,
   `identity.css`, `local-seo.css`, `media.css`, `performance-rail.css`,
   `redesign.css`, `style.css`, `js/media.js`. All were already unreferenced
   before this mission. Left in place; deleting them is a separate decision.
5. **Firefox and WebKit coverage** — not available here.

## Rollback

The redesign is isolated on its own branch and `main` is untouched:

```bash
git checkout main          # back to 5182570, the previous verified release
git branch -D redesign/live-in-every-frame   # only if abandoning the work
```

To roll back a single area, every change is confined to: `index.html`,
`feedback.html`, `ahmedabad-live-singer-band.html`, `css/foundation.css`,
`css/components.css`, `css/motion.css`, `css/pages/*.css`, `css/booking.css`,
`admin/css/admin.css` (`:root` only), `js/main.js`, `js/gallery.js`,
`js/booking.js`, `js/feedback.js`, `tests/check_code_security.py`.

## Next action

Review the branch, then decide whether to merge to `main`. Nothing should be
pushed or deployed without a separate explicit authorisation.
