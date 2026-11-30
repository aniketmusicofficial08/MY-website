# Aniket Patel & Band

The production website is [aniketmusic.pages.dev](https://aniketmusic.pages.dev/). Cloudflare Pages deploys this repository's `main` branch.

## Update the website

Edit the public pages, styles, scripts and media in `site-dist/`. This directory is ready to publish without a build step. The Pages Worker in `site-dist/_worker.js` serves the public routes, enforces browser security headers and keeps the admin pages out of caches. Keep media files under 25 MiB each.

Push a branch, check its Cloudflare Pages preview, and merge the verified commit into `main`. The public homepage, audience clips, local guide, and admin sign-in use the existing URLs.

## Backend

Bookings and administrator access use Supabase. The `supabase/` directory is outside the Cloudflare output and has its own release process. A Pages deployment updates the website only.

Stage the four Edge functions with their shared modules before applying outstanding database migrations. Deploy `create-enquiry` before `20261130000100_booking_admission_limits.sql` so it can handle duplicate suppression. The later `20261130000200_calendar_occupancy_lock.sql` serializes competing approvals and manual blocks under READ COMMITTED isolation. Existing conflicts require separate review. Keep service keys and email-provider credentials in the backend's secret store.
