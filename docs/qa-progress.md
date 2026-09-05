# QA Progress — v5 redesign verification

Recovery log for the QA pass over the uncommitted v5 redesign. This file is the
recovery source if the session is interrupted again. Updated as each checkpoint
completes — never only at the end.

## Recovered state (2026-09-04)

- **Branch:** `main`
- **HEAD:** `4aa67caa9997366e39c5ae3240acc089d27d2adf` — "Fix website defects and restore backend source parity"
- **Working tree:** dirty. 10 modified tracked files, 12 untracked paths. Nothing committed since the redesign began; the redesign lives entirely in the working tree.
- **Last write before the crash:** `tests/.build/create-enquiry.handler.ts` 18:12, `js/booking.js` 17:38 — the previous run had reached the point of running the backend contract gate.

### Task table (verified from files, not from prior conversation)

| Task | State | Evidence |
| --- | --- | --- |
| Design system document | COMPLETE | `DESIGN.md` 171 lines, written 17:05 |
| Design research | COMPLETE | `docs/v4-design-research.md` (Stitch research, 2026-08-28) — **do not repeat** |
| v5 token foundation | COMPLETE | `css/foundation.css` 712 lines with v5 tokens **and** v4 back-compat aliases (`--ink`, `--ivory`, `--amber`, …) so v4 pages still resolve |
| v5 components / motion | COMPLETE | `css/components.css` 454, `css/motion.css` 105 |
| Homepage v5 | COMPLETE (needs QA) | `index.html` 842 lines, cache-busted `?v=20260904-v5`, `css/pages/home.css` 783 lines |
| Booking desk v5 | COMPLETE (needs QA) | `css/booking.css` 537 lines rewritten, `js/booking.js` 536 lines |
| Secondary pages | v4-era, NOT re-cut for v5 | `feedback.html`, `ahmedabad-live-singer-band.html` last touched 2026-08-28, still `?v=20260828-v4` |
| Security / CI gates | COMPLETE | `tests/*.py`, `.github/workflows/security.yml` |
| Runtime QA | NOT STARTED | no `docs/qa-progress.md` existed; no screenshots or test artifacts on disk |

No screenshots or browser artifacts from the previous run exist anywhere in the
repo or scratchpad — the crash happened before any runtime verification.

## Baseline gates — 2026-09-04, run once

| Gate | Result | Evidence |
| --- | --- | --- |
| Repository policy | PASS | `scanned 125 tracked files` — 0 errors, 18 pre-existing WARNs (tracked raw originals, 22.77 MB feedback video under the 25 MB limit) |
| Resource integrity | PASS | `204/204 references resolve` — no missing files, no case mismatches, no duplicate ids |
| Static code security | PASS | no eval/new Function/document.write/outerHTML sinks; 10 pre-existing P2 WARNs (admin wildcard CORS, no Content-Type enforcement) |
| Security headers | PASS | 2 CSP policies checked, no `unsafe-inline`/`unsafe-eval`, no wildcard sources |
| Booking contract | PASS | `node --experimental-strip-types tests/create-enquiry.test.mjs` → `LOCAL PASS=36 FAIL=0` |
| JS syntax | PASS | `node --check` clean on all 11 scripts in `js/` and `admin/js/` |

## Server

- **URL:** http://127.0.0.1:4176
- **Process:** `python tests/serve_with_headers.py 4176`, PID 42764 (single instance; port was free before start)
- **CSP served:** `default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; media-src 'self'; connect-src 'self' https://ynhjbeuwfbdsrmzbpeiy.supabase.co; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests`
- **`/` returns:** HTTP 200, `X-Robots-Tag: all`

## QA harness note

The in-app browser pane does **not** run `IntersectionObserver` (a freshly constructed
observer never fires even its initial callback) and stalls on paint after a scroll, so
every scroll-driven behaviour on this page appeared broken there. The Chrome extension
surface is not connected on this machine. Runtime QA therefore runs against **real
headless Chrome 152 over CDP**, driven by a zero-dependency Node script
(`scratchpad/cdp.mjs`), with the HTTP cache disabled so edits take effect immediately.
That is the source of every runtime claim below.

Paths written as `scratchpad/...` and `shots/...` in this document refer to that
session's temporary working directory outside the repository. They are **not**
committed; the measurements quoted here are the durable record. Re-running the QA
means re-driving Chrome, not opening those files.

## Checkpoint A — Homepage desktop (1440×900)

**Status: PASS**

### Issues found and fixed

| # | Issue | Evidence | Fix |
| --- | --- | --- | --- |
| A1 | Header never gained `is-scrolled`, so it stayed transparent with ivory text over the ivory chapters (`#about`, `#connect`) — ivory `#f8f6f0` on ivory `#f6f2ea`, roughly 1:1 contrast. An accessibility blocker, not just a cosmetic one. | `js/shell.js` observed `.hero`; the v5 homepage arrival section is `#home.arrival` and no `.hero` exists in `index.html`, so `marker` was null and the observer was never created. Runtime at `scrollY=940`: `cls: "site-header"`, `bg: rgba(0,0,0,0)`. | `js/shell.js:100` — marker selector widened to `.hero, .arrival` (the two secondary pages still use `.hero`). Re-verified: `scrollY=940` → `cls: "site-header is-scrolled"`, `bg: rgba(8,8,8,0.88)`, `height: 74px`; back at top → `cls: "site-header"`. |
| A2 | `#connect` headline "Plan the *performance.*" collided with the lede below it. `.headline` runs `line-height: 0.94` at `font-size: 79.2px`, so the italic descenders fall outside the line box; box gap was exactly 0. Every other chapter spaces its headline; this one was missed. | Measured `h.bottom == p.top` (gap 0) with `line-height 74.4px < font-size 79.2px`. Visible in `shots/A12-connect.png`. A page-wide sweep of every `.headline`/`.display`/`.subhead` found this as the **only** instance. | `css/pages/home.css:559` — added `.connect__intro .headline { margin-bottom: 28px }` and `.connect__intro .chapter-index { margin-bottom: 20px }`, matching `.artist-copy` and `.story-sticky`. Re-verified gap = 28px; `shots/A12b-connect-fixed.png`. |
| A3 | Film-grain overlay was `position: absolute` on `<body>`, stretching it over the whole ~11,400px document — a ~16 megapixel raster layer repainted on scroll. | `getComputedStyle(document.body,'::after')` reported `height: 11405.6px`, `width: 1424.8px`, `z-index: 1`. | `css/motion.css:42` — changed to `position: fixed`, which is visually identical and viewport-sized. Verified `height: 900px`. |

### Investigated and dismissed (not defects)

- **Honeypot `input[name=company]`** reports a 177×32 box and `visibility: visible`. It is **correctly hidden**: `.hp-field` is `position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%)`, and `elementFromPoint` at the input's centre returns a different element. `getBoundingClientRect` on the child simply ignores the ancestor's clipping.
- **Lightbox `<img data-lightbox-img>`** reports `naturalWidth === 0` — it is the empty placeholder filled on open, not broken media.
- **`975+ LIVE SHOWS`** in an early screenshot was the `data-counter` animation mid-flight. The markup is `data-counter="1000"` with text `1000`.
- **Story visual "double image"** is `transform: scale(1.04)` Ken Burns on the inactive layers, plus source photography that itself contains a poster. Real media, left alone.

### Design-factuality audit

A repository-wide sweep of every numeric claim in `index.html`, `feedback.html`,
`ahmedabad-live-singer-band.html` and `js/` returns exactly two figures: **`10+ Years`**
and **`1000+ Shows` / `1000+ Nights`** (10 occurrences). These match the stated
positioning. No `500+ concerts`, no `100k+ audience`, no invented social proof anywhere.
Nothing removed, nothing added.

### Measured evidence at 1440×900 (after fixes)

- Document horizontal overflow: **0** (`scrollWidth 1440 == clientWidth 1440`)
- Elements escaping the viewport horizontally (excluding intentional scroll rails): **0**
- Clipped/truncated text nodes: **0**
- Broken images: **0** · Failed network requests: **0** · Console errors: **0**
- Links with no accessible name: **0**
- All 9 sections + header + footer inspected by screenshot (`scratchpad/shots/A01`–`A18`)

Interactive targets under 44px are all desktop inline text links at 24px height and
≥49px width — above the WCAG 2.2 AA 24×24 minimum. Re-checked at mobile in Checkpoint B.

## Checkpoint B — Mobile (390×844, then 360×800)

**Status: PASS**

### Issues found and fixed

| # | Issue | Evidence | Fix |
| --- | --- | --- | --- |
| B1 | Mood selector: five of the six moods were effectively undiscoverable. The tab strip scrolls horizontally, but `white-space: nowrap` made the first tab 294px wide in a 292px track, so nothing peeked past the right edge and there was no scroll affordance at all. | Runtime at 390px: `scrollWidth 1698` vs `clientWidth 292`, first tab width 294. `shots/B04-sound.png` shows a single tab filling the strip. | `css/pages/home.css:737` — replaced `white-space: nowrap` with `flex: 0 0 auto; max-width: 62vw`, letting the label wrap. The next tab now peeks by **42px at 390** and **31px at 360**, no tab is clipped (`anyClipped: false`). `shots/B04b-sound-fixed.png`. No new visual effect added — the affordance is the content itself. |
| B2 | At the very bottom of the page the fixed booking pill sat on top of the "Back to top" link and swallowed clicks along its left edge (pill `z-index: 95`). | At `scrollY = 13164`, pill box `[99,728,261,780]` vs back-link box `[16,728,109,760]` → `overlapsBackLink: true`. | `css/components.css:426` — `.footer__bottom { padding-bottom: 96px }` inside the same `max-width: 840px` query that shows the pill. Re-verified `overlapsBackLink: false`, `overlapsCopyright: false`. |
| B3 | Four links measured 23px tall — one pixel under the WCAG 2.2 SC 2.5.8 minimum. The three `.connect__socials` links sit 16px apart, which is under the 24px spacing exception, so they had to meet the size minimum on their own. | Audit `sub24targets` at both 390 and 360: Instagram/YouTube/Facebook (h 23) and Back to top (h 23). | `css/pages/home.css:608` — `.connect__socials a { padding: 6px 0 }` with the container margin trimmed 28px → 22px to keep the rhythm. `css/foundation.css:550` — `.footer__bottom a { padding: 5px 0 }`. |

### Not changed (deliberate)

The floating pill overlays body copy while scrolling. That is what a sticky mobile CTA
does, it hides correctly once the booking desk is in view (`is-hidden: true`,
`opacity: 0`, verified at both widths), and the booking-conversion value outweighs the
overlay. Left as designed.

### Measured evidence (after fixes)

| Metric | 390×844 | 360×800 |
| --- | --- | --- |
| Horizontal overflow | **0** | **0** |
| Elements escaping viewport | **0** | **0** |
| Clipped headings / text | **0** | **0** |
| Broken image crops | **0** | **0** |
| Targets under 24×24 | **0** | **0** |
| Console errors | **0** | **0** |
| Failed requests | **0** | **0** |
| Mood tabs reachable | 6/6, next peeks 42px | 6/6, next peeks 31px |
| Booking pill hides at desk | yes | yes |

Every homepage section screenshotted at 390 (`shots/B01`–`B17`) and the load-bearing
ones re-shot at 360 (`shots/C360-*`).

## Checkpoint C — Interactions

**Status: PASS**

### Issue found and fixed

| # | Issue | Evidence | Fix |
| --- | --- | --- | --- |
| C1 | Every in-page anchor landed with the target section's top 74–84px hidden behind the fixed header, so clicking any nav item cut off that chapter's index label and eyebrow. | Clicking each of `#about #sound #live #story #connect` gave `sectionTop: 0` against `headerH: 74`; `scroll-margin-top` was `0px` on all of them. | `css/foundation.css:96` — `html { scroll-padding-top: calc(var(--header-h) + 16px) }`, one rule covering every anchor on every page. Re-verified: all five now land at `sectionTop: 100`, clearing the header by 16–26px. |

### Verified working (no change made)

| Control | Open | Interact | Close | Keyboard | Console |
| --- | --- | --- | --- | --- | --- |
| **Navigation** | 5 in-page anchors + 2 cross-page | all resolve, none missing | — | skip link → `#main-content` exists; "Back to top" → `scrollY 0` | clean |
| **Mobile menu** (390) | toggle 48×48, `aria-expanded` false→true, label swaps to "Close navigation menu" | full-screen `[0,0,390,844]`, `role="dialog"`, `aria-modal="true"`, `aria-label` set, `main.inert = true`, 7 links visible | Escape closes and clears `role`/`aria-modal`/`inert`; clicking a link closes it and scrolls (`scrollY 754`) | Tab cycles inside the drawer (Artist → … → Performances); **focus returns to the toggle** on Escape after both a real pointer click and a keyboard activation | clean |
| **Mood selector** | 6 tabs | each click selects exactly one tab and activates exactly the panel named by its `aria-controls` (6/6 match) | — | full APG tablist: ArrowRight/ArrowLeft move and select, Home → 0, End → 5, ArrowLeft from 0 wraps to 5; roving tabindex correct at every step | clean |
| **Performance rail** | `tabindex="0"`, `aria-label="Live performance videos and photographs archive"` | Next 0 → 1020 (= max), Prev → 0 | — | ArrowRight 0 → 1020, ArrowLeft → 0, page scroll unaffected | clean |
| **Photo lightbox** | click opens, `role="dialog"`, `aria-modal="true"`, body locked, `main.inert`, focus moves to Close | ArrowRight → image 2 of 4 (loaded), ArrowLeft → back to 1 of 4; captions update | Escape closes, unlocks body, removes `inert` | Tab stays inside the modal; **focus restored to the originating thumbnail** | clean |
| **Performance video modal** | 5 triggers across `#live` and `#reel`; opens with correct `src`, `poster`, caption; focus moves to the `<video>` | — | Escape closes **and clears `src`** so the file stops downloading; backdrop `pointerdown` also closes | focus restored to the trigger | clean |
| **Feedback videos** | 3 triggers in `#proof`, correct `customer-feedback-0{1,2,3}.mp4` sources and captions | — | closes via backdrop, `src` cleared | focus restored | clean |

### Harness limitations (not site defects)

- `video.readyState` stays `0` in headless Chrome: the headless build ships without the
  proprietary H.264 decoder, and `tests/serve_with_headers.py` (Python
  `SimpleHTTPRequestHandler`) does not honour `Range` requests. The files themselves
  serve correctly — `HTTP 200`, `Content-Type: video/mp4`, full byte counts. Cloudflare
  Pages supports `Range`.
- The local server labels `.webp` as `application/octet-stream` because this machine's
  Python mimetypes registry has no `.webp` entry. Images still render (`nosniff` does not
  block images), and Pages serves `image/webp`. Local-harness only; no production impact.
- An early reading of "focus not restored on menu close" was an artifact of driving the
  toggle with a synthetic `.click()` while focus sat on `<body>`. Under both real user
  paths focus is restored correctly.

## Checkpoint D — Booking desk (highest priority)

**Status: PASS**

### Test-safety

No production enquiry was ever sent. Every `POST /create-enquiry` was intercepted by a
`window.fetch` stub inside the page; the CDP network log for the whole run confirms the
only requests that reached `ynhjbeuwfbdsrmzbpeiy.supabase.co` were:

```
GET     /functions/v1/get-availability?from=2026-09-01&to=2026-09-30
OPTIONS /functions/v1/get-availability?from=2026-09-01&to=2026-09-30
GET     /functions/v1/get-availability?from=2026-10-01&to=2026-10-31
OPTIONS /functions/v1/get-availability?from=2026-10-01&to=2026-10-31
```

`POST` count to Supabase across every run: **0**. Availability is a read, and reading it
is exactly what a visitor's browser does; the production workflow smoke-tests the same
endpoint.

### Supabase contract — unchanged and verified four ways

The event-type allow-list is identical across all four places it is written, in the same
order, all ten values:

| Source | Values |
| --- | --- |
| `index.html` option `data-value` | Weddings, Corporate Events, Private Parties, Birthdays, Anniversaries, Housewarming Ceremonies, Clubs, Cultural Events, Garba Night, Special Celebrations |
| `supabase/functions/create-enquiry/index.ts` `EVENT_TYPES` | identical |
| `admin/js/core.js` | identical |
| `supabase/migrations/*.sql` CHECK literals | all ten present |

The UI shows friendlier labels ("Garba Night & Navratri") while submitting the canonical
value ("Garba Night"), which is what the Edge Function expects. Nothing in the schema,
the function, or the migrations was touched.

The submitted payload matches the function's expected shape exactly:

```json
{"name":"…","phone":"…","email":"…","eventType":"Garba Night",
 "eventDate":"2026-09-04","location":"…","message":"…","company":""}
```

### Field-by-field results

| Step | Result |
| --- | --- |
| Event type | Combobox: `aria-haspopup="listbox"`, `role="listbox"`, 10 options + placeholder, selection writes the canonical value to the hidden input and closes the popup |
| Date | Opens, loads real availability for the visible month, renders 30 cells — 27 `available`, 3 `past` and **disabled**; clicking a past cell leaves `eventDate` empty. Month nav works (Sep → Oct → Sep); Prev is disabled at the current month |
| Availability | Live `get-availability` returns `{"ok":true,…}`; statuses map to the Available / Booked / Unavailable legend |
| Location, Name, Phone, Email, Message | all bound, all submitted verbatim |
| Honeypot | `company` posted as `""`, correctly clipped from view |

### Validation (all block the request — 0 network calls)

| Input | Message | Focus moved to |
| --- | --- | --- |
| empty form | "Please enter your name." | `name` |
| name "A" | "Please enter your name." | `name` |
| phone "abcd" | "Please enter a valid phone number." | `phone` |
| email "not-an-email" | "Please enter a valid email address." | `email` |
| empty location | "Please enter the event location." | `location` |
| empty message | "Please tell us about your celebration." | `message` |
| no event type | "Please choose an event type." | `#event-type-button`, `aria-invalid="true"` |
| no event date | "Please choose an event date." | date trigger, `aria-invalid="true"` |

### Success and error states

| Response | Behaviour |
| --- | --- |
| `200 {ok:true}` | Shell flips to `data-state="success"`; panel shows Celebration / Reserved date / City · Venue plus "Send another enquiry" and "Return to top". Exactly **one** POST — no double-submit. `shots/D-success.png` |
| "Send another enquiry" | Returns to `data-state="form"` with every field cleared and both custom controls back to their placeholder text |
| `409 date_unavailable` | "That date is no longer available. Please choose another date." — date cleared, availability cache dropped, **picker reopened** |
| `400 invalid_input {field}` | Shows that field's message and focuses it |
| `500 server_error` | "Something went wrong on our end. Please try again in a moment." |
| network failure | "We could not reach the server. Please check your connection and try again." |
| after every path | submit button re-enabled, `aria-busy` removed |

Status messages are announced: the status element carries `role="status"`.

### Calendar keyboard

Roving tabindex holds exactly one tabbable cell. ArrowRight → next day, ArrowDown → +7
days, ArrowLeft/ArrowUp reverse it, Enter selects and closes the panel, Escape closes and
**returns focus to the trigger**. Cell labels read "4 September 2026, available".

### Issue found and fixed

| # | Issue | Evidence | Fix |
| --- | --- | --- | --- |
| D1 | After "Send another enquiry" the event-type control read "Select an event" while a freshly loaded page reads "Select an event occasion" — the reset state did not match the initial state. | `resetForm()` hard-coded a different string from `index.html:545` and the placeholder option at `index.html:549`. | `js/booking.js:426` — reset now writes "Select an event occasion". Re-verified. |

### Noted, not changed

`css/booking.css:82–125` styles `.step-pip`, and `js/booking.js` maintains a
`updateStepper`/`computeActiveStep` pair for `[data-planner-steps] .step-pip`, but no such
markup exists in `index.html` — so `stepPips` is always empty and the whole path is dead.
The "5-step" promise is met by the inline STEP 01–05 field labels, so nothing is broken
for a user. Left alone rather than risk touching working booking code; logged as a
follow-up.

## Checkpoint E — Secondary pages

**Status: PASS**

Pages: `feedback.html`, `ahmedabad-live-singer-band.html`. Both are the v4-era cuts; they
were **not** rebuilt — only the defects below were fixed.

### Issues found and fixed

| # | Issue | Evidence | Fix |
| --- | --- | --- | --- |
| E1 | **Nav contrast failure on `feedback.html`.** Its hero is ivory, so the transparent header sits on a light ground, but `.nav-menu > a` hard-codes `color: var(--text-secondary)`. Measured `#dcd6cb` on `#f6f2ea` ≈ **1.22:1**, and the current-page link `#f8f6f0` on `#f6f2ea` = **1:1 — literally invisible** (`shots/Efb-0.png` shows only its underline). The page's existing `.site-header{color:var(--ink)}` fixed the brand but could not reach the links, which set their own colour. | Computed colours read directly off the live page. | Structural, so it cannot drift back: `css/foundation.css:313` — the header now publishes `--nav-ink`, `--nav-ink-strong`, `--nav-cta-ink`, and `.nav-menu > a` / its hover / current / CTA rules consume those. `css/pages/feedback.css` then re-points the three tokens for `.site-header:not(.is-scrolled)` only. Now ≥8.8:1 on every link and 12.4:1 on the CTA; `shots/Efb-0-fixed.png`. Homepage nav colours verified **byte-identical** before and after, top and scrolled. |
| E2 | **Four dead cross-page anchors.** Both pages linked to `index.html#music` and `index.html#formats`; the v5 homepage has neither id, so those clicks dumped the visitor at the top of the homepage. Two were nav items, two were in-body CTAs ("Explore the music ↗", "Explore performance formats ↗"). | Homepage ids are `home about sound live reel story connect proof academies`. | Repointed to the real sections — `#music` → `#sound`, `#formats` → `#story` — and the nav labels brought in line with the homepage ("Music" → "The Sound", "Formats" → "1000+ Nights"). All six remaining cross-page anchors verified to resolve against an id in `index.html`. |
| E3 | Both pages still requested assets with `?v=20260828-v4`, a different cache key from the homepage's, while `foundation.css`, `components.css`, `motion.css` and `shell.js` all changed today. | 26 asset references across the three pages carried two different tokens. | All three pages now use a single `?v=20260904-v5.1`. |

### Verified (no change needed)

| Check | `feedback.html` | `ahmedabad-live-singer-band.html` |
| --- | --- | --- |
| Horizontal overflow (1440 / 390) | 0 / 0 | 0 / 0 |
| Clipped text | 0 | 0 |
| Broken images | 0 | 0 |
| Console errors | 0 | 0 |
| Header scroll state | transparent → `is-scrolled` correctly | transparent → `is-scrolled` correctly |
| Brand consistency | same header, brand mark, nav, footer, type scale and palette as the homepage | same |
| `<title>` | "Customer Feedback Videos \| Aniket Patel & Band" | "Live Singer & Band in Ahmedabad \| Aniket Patel & Band" |
| Canonical / lang | `/feedback.html`, `en` | `/ahmedabad-live-singer-band.html`, `en` |
| Heading structure | 1 × h1, 2 × h2 | 1 × h1, 6 × h2 |
| JSON-LD | none (video gallery) | 1 block |
| Media | 3 customer videos with posters, all resolve | hero picture with 4-width srcset, all resolve |
| Targets under 24×24 | none | 5, all **inline links inside sentences** — exempt under the WCAG 2.2 SC 2.5.8 "Inline" exception, confirmed against the markup |

An earlier reading of "bad crops on the feedback video cards" was wrong: `boxAR 0.56 ==
natAR 0.56`, so the posters are not cropped at all. The mid-card screenshot simply landed
below the faces because a card is 1432px tall at 1440 width. `shots/Efb-1.png` shows both
subjects framed correctly.

## Checkpoint F — Final quality

**Status: PASS**

### Breakpoint regression — 3 pages × 7 viewports = 21 runs, all PASS

Viewports: 1440×900, 1366×768, 1024×768, 768×1024, 430×932, 390×844, 360×800.

| Metric | Result across all 21 runs |
| --- | --- |
| Document horizontal overflow | **0** everywhere |
| Elements escaping the viewport | **0** everywhere |
| Clipped / truncated text | **0** everywhere |
| Broken images | **0** everywhere |
| Console errors | **0** everywhere |
| Header transparent → `is-scrolled` | correct on all three pages at every width |

The only sub-24×24 targets anywhere are the five inline links inside sentences on
`ahmedabad-live-singer-band.html`, exempt under the WCAG 2.2 SC 2.5.8 "Inline" exception.

### Accessibility

| Check | index | feedback | ahmedabad |
| --- | --- | --- | --- |
| `lang` | en | en | en |
| Landmarks (header/nav/main/footer) | 1/2/1/1 | 1/2/1/1 | 1/2/1/1 |
| Every `<nav>` labelled | yes | yes | yes |
| `<h1>` count | 1 | 1 | 1 |
| Heading-level skips | 0 | 0 | 0 |
| Images missing `alt` | 0 | 0 | 0 |
| Interactive controls with no accessible name | 0 | 0 | 0 |
| Sections with `aria-labelledby`/`aria-label` | 9/9 | 3/3 | 7/7 |
| Skip link resolves | `#main-content` ✓ | ✓ | ✓ |
| Focus ring under real Tab | `solid 2px #d9913b`, `outline-offset: 4px` | ✓ | ✓ |

First Tab stop is the skip link and it becomes visible on focus. Form inputs carry
`autocomplete` (`name`, `tel`, `email`; honeypot `off`). Modals set `role="dialog"`,
`aria-modal`, trap Tab, close on Escape and restore focus (Checkpoint C). Status
messages use `role="status"`.

**Accessibility blockers remaining: 0.** The two that existed (A1 and E1, both
ivory-on-ivory nav) are fixed and re-measured.

### Reduced motion (`prefers-reduced-motion: reduce`, emulated)

| Signal | Value |
| --- | --- |
| `has-motion` class | not applied |
| Film grain `::after` | `display: none` |
| Stage spotlight `::before` | `display: none` |
| `[data-reveal]` elements | 23/23 at `opacity: 1`, `transform: none` |
| Reveal transition durations | all `0s` |
| Magnetic button transform | `none` |
| `scroll-behavior` | falls back to `auto` |
| Counters | jump straight to final value |
| Custom cursor | its rAF loop is gated on `!reduceMotion`, so the element never moves |

### Performance

Two below-the-fold images were being fetched eagerly on every load:

| Issue | Fix |
| --- | --- |
| `#reel` frame `band-live-1600.webp` (**397 KB**, the page's single largest asset) had no `loading` attribute and no intrinsic size, despite sitting ~4,100px down. | `index.html:411` — added `loading="lazy" decoding="async" width="1600" height="1200"`. |
| The four `.story-visual-stage` layers (~600 KB) loaded eagerly even though the whole stage is `display: none` at ≤1024px, so phones downloaded images they never render. | `index.html:433` — `loading="lazy" decoding="async"` on all four. |

| Initial-load image payload | Before | After |
| --- | --- | --- |
| Desktop 1440 | 1007 KB / 8 requests | **452 KB / 5 requests** (−55%) |
| Mobile 390 | 611 KB / 6 requests | **215 KB / 5 requests** (−65%) |

Other measurements: FCP 208–264 ms, DOMContentLoaded ~150–200 ms, load ~380–410 ms,
**CLS 0.062** (Google's "good" threshold is < 0.1; the bulk is one web-font swap reflowing
the hero title and nav). The hero image is correctly configured — `srcset` with `w`
descriptors, `sizes="100vw"`, intrinsic `width`/`height`, `fetchpriority="high"`.
`crowd-live-1179.webp` (60 KB) still loads eagerly because it is a CSS background on the
footer scene, which cannot be lazy-loaded declaratively; left as is.

### SEO

All three pages carry `<title>`, meta description, canonical and the full Open Graph set.
`index.html` and `ahmedabad-live-singer-band.html` each ship one JSON-LD block.
`feedback.html` was the only page without Twitter card tags — added for parity
(`twitter:card`, `title`, `description`, `image`). `robots.txt` allows the public site and
disallows `/admin/`; it documents deliberately deferring the sitemap URL until the
production domain is configured, so the absent `sitemap.xml` is a recorded decision, not
an oversight.

### CSP and security

Scanned all 9 HTML files (3 public + 6 admin):

```
inline <script> blocks : 0    (application/ld+json is data, not executed)
<style> blocks         : 0
style="" attributes    : 0
on*="" handlers        : 0
```

So the strict policy holds with neither `unsafe-inline` nor `unsafe-eval`. Served CSP
verified live at `http://127.0.0.1:4176`. Zero CSP violations in the console across every
run in this session.

### Gates re-run after all fixes

| Gate | Result |
| --- | --- |
| Repository policy | **PASS** — no secrets, no forbidden paths, no oversized files (same 18 pre-existing WARNs) |
| Resource integrity | **PASS** — 204/204 references resolve, no case mismatches |
| Static code security | **PASS** — no dangerous sinks (same 10 pre-existing P2 WARNs) |
| Security headers | **PASS** — 2 CSPs, no unsafe-inline/eval, no wildcards |
| Booking contract | **PASS** — 36/36 |
| JS syntax | **PASS** — all 11 scripts parse |

## Summary

| Checkpoint | Status |
| --- | --- |
| Baseline gates | PASS |
| A — Homepage desktop 1440×900 | PASS (3 fixes) |
| B — Mobile 390×844 / 360×800 | PASS (3 fixes) |
| C — Interactions | PASS (1 fix) |
| D — Booking desk | PASS (1 fix) |
| E — Secondary pages | PASS (3 fixes) |
| F — Breakpoints, a11y, motion, perf, SEO, CSP | PASS (3 fixes) |

Console errors **0** · horizontal overflow **0** · broken media **0** · accessibility
blockers **0** · security gates **PASS** · CSP **PASS** · backend contracts **PASS**.

### Files changed during recovery

`index.html`, `feedback.html`, `ahmedabad-live-singer-band.html`, `css/foundation.css`,
`css/components.css`, `css/motion.css`, `css/pages/home.css`, `css/pages/feedback.css`,
`js/shell.js`, `js/booking.js`, `docs/qa-progress.md` (new).

No file was reset, reverted, cleaned or deleted. No media was replaced. The Supabase
schema, migrations and Edge Functions were not touched. Booking functionality is intact
and was exercised end to end.

### Open follow-ups (non-blocking)

1. **Dead stepper code.** `css/booking.css:82–125` styles `.step-pip` and `js/booking.js`
   maintains `updateStepper`/`computeActiveStep` for `[data-planner-steps] .step-pip`, but
   that markup does not exist in `index.html`. Nothing is broken for a user — the STEP
   01–05 field labels carry the promise — but `computeActiveStep()` runs `readForm()` on
   every keystroke for no effect. Either add the pips or drop the path.
2. **No `sitemap.xml`.** Deliberately deferred in `robots.txt` until the production
   domain is configured. Worth doing at launch.
3. **Pre-existing gate warnings**, unchanged by this pass: 18 repo-policy WARNs (tracked
   raw originals; a 22.77 MB feedback video under the 25 MB limit) and 10 static-security
   P2 WARNs (admin wildcard CORS, no Content-Type enforcement on Edge Functions).
4. **Local dev server fidelity.** `tests/serve_with_headers.py` does not honour `Range`
   requests and labels `.webp` as `application/octet-stream` on this machine. Neither
   affects production (Cloudflare Pages handles both), but it makes local video seeking
   and MIME checks unreliable.
