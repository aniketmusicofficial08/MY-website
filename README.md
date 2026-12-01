# Aniket Patel & Band

Edit the public site in `site-dist/`. Cloudflare Pages serves this directory directly, including its advanced-mode `_worker.js`. Register new routes and assets in the Worker. The production branch is `main`.

## Preview and publish

Run `wrangler pages dev site-dist --port 3000` from the repository root. Check the local Worker with `node tests/pages-smoke.mjs http://127.0.0.1:3000`. With Python Playwright and Chromium installed, run `python tests/public-browser.py` against that server. Set `CHROMIUM_PATH` to use a system Chromium. All booking submissions in this test are intercepted.

Push the feature branch to request a Pages preview. Run `node tests/pages-smoke.mjs <preview-url>` against the deployment shown in Cloudflare. Merge to main to publish the frontend after review. For a Pages upload, use the contents of `site-dist/` at the archive root.

## Supabase release

Pages uses the configured Supabase service. Deploying the frontend and applying the backend security changes are separate releases. Test the four Edge Functions and the two November 30 migrations in Supabase staging. Deploy the updated Edge Functions before applying the admission-limits migration so duplicate requests do not send duplicate emails. Apply the occupancy-lock migration next. Existing admins keep access. Provision new admins explicitly by verified user ID.

After those migrations, apply `20261201000100_admin_membership_privileges.sql` to restrict each signed-in account to its own active membership. Redeploy `admin-booking`, `admin-calendar` and `create-enquiry` to enable no-store headers on their JSON responses. The updated admin frontend clears the previous persistent session on the next admin visit. Sign in again to use the dashboard.

Run `node --test tests/edge-validation.test.mjs` on Node 24 for the mocked Edge handlers. Run `node tests/booking-db.mjs <postgres-bin-directory> <path-to-pg-module>` for isolated PostgreSQL checks of permissions, quotas, duplicates and overlapping calendar operations.

After Pages publishes, run `node tests/pages-smoke.mjs https://aniketmusic.pages.dev --live-calendar` to check the public routes, the live availability response and the browser permissions for enquiry submission. The check never submits a booking.
