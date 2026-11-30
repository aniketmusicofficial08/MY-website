# Aniket Patel & Band

The production website is [aniketmusic.pages.dev](https://aniketmusic.pages.dev/). Cloudflare Pages deploys this repository's `main` branch.

## Update the website

Edit the public pages, styles, scripts and media in `site-dist/`. This directory is ready to publish without a build step. The Pages Worker in `site-dist/_worker.js` serves the public routes, enforces browser security headers and keeps the admin pages out of caches. Keep media files under 25 MiB each.

Push a branch, check its Cloudflare Pages preview, and merge the verified commit into `main`. The public homepage, audience clips, local guide, and admin sign-in use the existing URLs.

## Backend

Bookings and administrator access use the existing Supabase service. This website release preserves the previous production branch's `supabase/` tree. The Cloudflare output contains only the public site.

The [backend release source](https://github.com/aniketmusicofficial08/MY-website/tree/546e081ab2bfb12ffbd464f14c2d9eefbbbbfa3c/supabase) is staged separately. Test the four Edge functions and the admission and calendar migrations in staging before a backend rollout.

Run `node tests/pages-smoke.mjs` to check the public pages, admin sign-in page and video seeking against production. Pass a preview URL to check a preview deployment.
