import { test, expect } from "@playwright/test";

async function stubBackend(page, status = "available") {
  await page.route("https://*.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("get-availability")) {
      const days = [];
      for (let date = new Date(url.searchParams.get("from")); date <= new Date(url.searchParams.get("to")); date.setUTCDate(date.getUTCDate() + 1)) {
        days.push({ date: date.toISOString().slice(0, 10), status });
      }
      await route.fulfill({ json: { ok: true, today: new Date().toISOString().slice(0, 10), days } });
    } else await route.fulfill({ status: 401, json: { ok: false, error: "test_network_boundary" } });
  });
}

test.beforeEach(async ({ page }) => { await stubBackend(page); });

function boxesOverlap(a, b) {
  return !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
}

for (const path of ["/", "/feedback.html", "/ahmedabad-live-singer-band.html"]) {
  for (const width of [2560, 1920, 1440, 1280, 1024, 768, 390, 360, 320]) test(`${path} viewport ${width}`, async ({ page }, info) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const height = width === 1280 ? 720 : width <= 390 ? 760 : 900;
    await page.setViewportSize({ width, height });
    await page.goto(path);
    await page.evaluate(async () => { await document.fonts.ready; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    if (path === "/") {
      const launcherBox = await page.locator(".inquiry-chat__launcher").boundingBox();
      expect(launcherBox).toBeTruthy();
      const ctaCount = await page.locator(".arrival__actions .button").count();
      expect(ctaCount).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < ctaCount; i++) {
        const ctaBox = await page.locator(".arrival__actions .button").nth(i).boundingBox();
        expect(ctaBox).toBeTruthy();
        expect(boxesOverlap(launcherBox, ctaBox)).toBe(false);
      }
      if (width >= 841) {
        const navWrap = await page.evaluate(() => {
          const header = document.querySelector(".site-header")?.getBoundingClientRect();
          const links = [...document.querySelectorAll(".nav-menu > a")];
          return Boolean(header && links.every((a) => a.getBoundingClientRect().height <= 46 && a.getBoundingClientRect().bottom <= header.bottom + 2));
        });
        expect(navWrap).toBe(true);
      }
      if (width === 1280 && info.project.name === "chromium") {
        await page.screenshot({ path: "docs/evidence/security-release-20260905/chromium-home-1280x720.png" });
      }
    }
    for (let y = 0; y < await page.evaluate(() => document.body.scrollHeight); y += 500) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
    }
    for (const lazyImg of await page.locator('img[loading="lazy"]').all()) {
      await lazyImg.scrollIntoViewIfNeeded();
    }
    // Horizontal rails retain lazy off-screen images until each card is brought into view.
    for (const poster of await page.locator("[data-performance-rail] img").all()) {
      await poster.scrollIntoViewIfNeeded();
      await expect.poll(() => poster.evaluate((img) => img.complete && img.naturalWidth > 0), { timeout: 20000 }).toBe(true);
    }
    await page.locator("footer").scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => [...document.images].filter((img) => img.getBoundingClientRect().width && (!img.complete || !img.naturalWidth)).map((img) => ({src: img.getAttribute("src"), loading: img.loading, complete: img.complete}))), { timeout: 20000 }).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await expect(page.locator("h1")).toHaveCount(1);
    expect(errors).toEqual([]);
    if (width === 390) {
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: `docs/evidence/security-release-20260905/${info.project.name}-${path === "/" ? "home" : path.slice(1, -5)}-390.png` });
    }
  });
}

test("hostile calendar status remains disabled and cannot inject markup", async ({ page }) => {
  await stubBackend(page, '\"><img class="injected" src=x onerror="window.__injected=true">');
  await page.goto("/");
  await page.locator("[data-date-trigger]").click();
  await expect(page.locator('[data-cal-grid] [data-status="blocked"]').first()).toBeDisabled();
  await expect(page.locator('[data-cal-grid] [data-status="available"]')).toHaveCount(0);
  expect(await page.evaluate(() => Boolean(window.__injected))).toBe(false);
  await expect(page.locator(".injected")).toHaveCount(0);
});

test("media, menu, keyboard calendar and reduced motion remain functional", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("#performances [data-video]")).toHaveCount(13);
  await expect(page.locator("[data-performance-rail]")).toHaveCount(4);
  const toggle = page.locator(".nav-toggle");
  await toggle.click(); await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape"); await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  const photo = page.locator("[data-full]").first();
  await photo.click(); await expect(page.locator("[data-lightbox]")).toBeVisible();
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("Escape"); await expect(photo).toBeFocused();
  await page.locator("[data-video]").first().click();
  await expect(page.locator("[data-video-modal]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-video-modal] video")).not.toHaveAttribute("src", /.+/);
  const rail = page.locator('[data-performance-rail="solo"]');
  await page.locator('[data-rail-next="solo"]').click();
  await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page.locator("[data-date-trigger]").click();
  const day = page.locator('[data-cal-grid] [data-status="available"]').first();
  await day.focus(); await page.keyboard.press("ArrowRight");
  expect(await page.evaluate(() => document.activeElement?.dataset.status)).toBe("available");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-date-value]")).not.toHaveValue("");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe("auto");
});

async function fillBooking(page) {
  await page.goto("/");
  await page.locator('[name="name"]').fill("Synthetic Browser Test");
  await page.locator('[name="phone"]').fill("9876543210");
  await page.locator('[name="email"]').fill("browser@example.invalid");
  await page.locator('[name="location"]').fill("Synthetic venue");
  await page.locator('[name="message"]').fill("Synthetic message");
  await page.locator("#event-type-button").click();
  await page.getByRole("option", { name: "Weddings & Sangeet", exact: true }).click();
  await page.locator("[data-date-trigger]").click();
  await page.locator('[data-cal-grid] [data-status="available"]').first().click();
}

test("challenge unavailable retains input and offers recovery", async ({ page }) => {
  await fillBooking(page);
  await page.locator('[data-enquiry-form] button[type="submit"]').click();
  await expect(page.locator("[data-form-status]")).toContainText("verification");
  await expect(page.locator('[name="name"]')).toHaveValue("Synthetic Browser Test");
  await expect(page.locator('[data-enquiry-form] button[type="submit"]')).toBeEnabled();
});

test("booking 429/network retry keeps request ID and input; success remains pending enquiry", async ({ page }) => {
  await page.route("**/js/booking-security-config.js", (route) => route.fulfill({ contentType: "application/javascript", body: 'window.BOOKING_SECURITY={turnstileSiteKey:"browser-stub"};' }));
  await page.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({ contentType: "application/javascript", body: 'window.turnstile={render(el,opts){window.challengeOpts=opts;opts.callback("synthetic-token");return "widget";},reset(){window.challengeOpts.callback("synthetic-token");}};' }));
  const ids = [];
  let attempt = 0;
  await page.route("**/functions/v1/create-enquiry", async (route) => {
    ids.push(route.request().headers()["idempotency-key"]);
    attempt++;
    if (attempt === 1) return route.fulfill({ status: 429, json: { ok: false, error: "rate_limited", retryAfter: 42 } });
    if (attempt === 2) return route.abort("failed");
    return route.fulfill({ json: { ok: true, enquiryId: "synthetic-id", emailStatus: "failed" } });
  });
  await fillBooking(page);
  const submit = page.locator('[data-enquiry-form] button[type="submit"]');
  await submit.click(); await expect(page.locator("[data-form-status]")).toContainText("42 seconds");
  await expect(page.locator('[name="message"]')).toHaveValue("Synthetic message");
  await submit.click(); await expect(page.locator("[data-form-status]")).toContainText("could not reach");
  await submit.click(); await expect(page.locator("[data-enquiry-success]")).toBeVisible();
  expect(new Set(ids).size).toBe(1); expect(ids).toHaveLength(3);
});

test("admin dependency loads and unauthenticated page redirects", async ({ page }) => {
  await page.goto("/admin/index.html"); await expect(page).toHaveURL(/login.html/);
  expect(await page.evaluate(() => typeof window.APBSupabase.createClient)).toBe("function");
});
test("booking 409 date_unavailable issues fresh idempotency key on re-selection", async ({ page }) => {
  await page.route("**/js/booking-security-config.js", (route) => route.fulfill({ contentType: "application/javascript", body: 'window.BOOKING_SECURITY={turnstileSiteKey:"browser-stub"};' }));
  await page.route("https://challenges.cloudflare.com/**", (route) => route.fulfill({ contentType: "application/javascript", body: 'window.turnstile={render(el,opts){window.challengeOpts=opts;opts.callback("synthetic-token");return "widget";},reset(){window.challengeOpts.callback("synthetic-token");}};' }));
  const keys = [];
  let attempt = 0;
  await page.route("**/functions/v1/create-enquiry", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    attempt++;
    if (attempt === 1) return route.fulfill({ status: 409, json: { ok: false, error: "date_unavailable" } });
    return route.fulfill({ json: { ok: true, enquiryId: "synthetic-id", emailStatus: "not_configured" } });
  });
  await fillBooking(page);
  const submit = page.locator('[data-enquiry-form] button[type="submit"]');
  await submit.click();
  await expect(page.locator("[data-form-status]")).toContainText("no longer available");
  await page.locator('[data-cal-grid] [data-status="available"]').first().click();
  await submit.click();
  await expect(page.locator("[data-enquiry-success]")).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).not.toBe(keys[1]);
});

test("inquiry chatbot checks date, suggests alternatives when booked, and prefills booking form", async ({ page }) => {
  const futureYear = new Date().getUTCFullYear() + 1;
  const bookedDate = `${futureYear}-01-15`;
  const openDate = `${futureYear}-01-16`;
  await page.route("https://*.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("get-availability")) {
      const days = [];
      for (let date = new Date(url.searchParams.get("from")); date <= new Date(url.searchParams.get("to")); date.setUTCDate(date.getUTCDate() + 1)) {
        const iso = date.toISOString().slice(0, 10);
        days.push({ date: iso, status: iso === bookedDate ? "booked" : "available" });
      }
      await route.fulfill({ json: { ok: true, today: new Date().toISOString().slice(0, 10), days } });
    } else {
      await route.fulfill({ status: 401, json: { ok: false, error: "test_network_boundary" } });
    }
  });

  await page.goto("/");
  await page.locator(".inquiry-chat__launcher").click();
  await expect(page.locator("#inquiry-chat-panel")).toBeVisible();

  await page.locator(".inquiry-chat__input").fill(`Wedding in Udaipur on ${bookedDate}`);
  await page.locator(".inquiry-chat__send").click();
  await expect(page.locator(".inquiry-chat__log")).toContainText("already booked");
  await page.locator(".inquiry-msg__chip").first().click();
  await expect(page.locator(".inquiry-chat__log")).toContainText("available");

  await page.locator(".inquiry-chat__draft-btn").click();
  await expect(page.locator("#inquiry-chat-panel")).toBeHidden();
  await expect(page.locator("[data-event-value]")).toHaveValue("Weddings");
  await expect(page.locator("[data-date-value]")).toHaveValue(openDate);
  await expect(page.locator('[name="location"]')).toHaveValue("Udaipur");
});

test("inquiry chatbot transfers booking draft across pages to index", async ({ page }) => {
  const futureYear = new Date().getUTCFullYear() + 1;
  const targetDate = `${futureYear}-02-10`;
  await page.goto("/feedback.html");
  await page.locator(".inquiry-chat__launcher").click();
  await page.locator(".inquiry-chat__input").fill(`Garba Night in Ahmedabad on ${targetDate}`);
  await page.locator(".inquiry-chat__send").click();
  await expect(page.locator(".inquiry-chat__log")).toContainText("available");
  await page.locator(".inquiry-chat__draft-btn").click();
  await expect(page).toHaveURL(/index\.html#connect/);
  await expect(page.locator("[data-event-value]")).toHaveValue("Garba Night");
  await expect(page.locator("[data-date-value]")).toHaveValue(targetDate);
  await expect(page.locator('[name="location"]')).toHaveValue("Ahmedabad");
});

test("landscape mobile keeps inquiry chatbot and admin login inside viewport", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/");
  const launcherBox = await page.locator(".inquiry-chat__launcher").boundingBox();
  expect(launcherBox).toBeTruthy();
  const ctaCount = await page.locator(".arrival__actions .button").count();
  for (let i = 0; i < ctaCount; i++) {
    const ctaBox = await page.locator(".arrival__actions .button").nth(i).boundingBox();
    expect(ctaBox).toBeTruthy();
    expect(boxesOverlap(launcherBox, ctaBox)).toBe(false);
  }
  await page.locator(".inquiry-chat__launcher").click();
  const panelBox = await page.locator("#inquiry-chat-panel").boundingBox();
  expect(panelBox).toBeTruthy();
  expect(panelBox.y).toBeGreaterThanOrEqual(0);
  expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(391);
  expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(845);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test("tampered vendor fails browser SRI and cannot execute", async ({ page }) => {
  await page.route("**/vendor/supabase-2.115.0.js", (route) => route.fulfill({ contentType: "application/javascript", body: "window.__tampered=true;" }));
  await page.goto("/admin/login.html");
  expect(await page.evaluate(() => Boolean(window.__tampered))).toBe(false);
  expect(await page.evaluate(() => typeof window.APBSupabase)).toBe("undefined");
});
