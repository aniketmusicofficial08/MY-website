// Read-only checks for Cloudflare Pages or the local Wrangler Pages runtime.
import assert from "node:assert/strict";

const production = new URL("https://aniketmusic.pages.dev");
const origin = new URL(process.argv[2] || production);
const local = origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
const preview = origin.hostname.endsWith("." + production.hostname);
assert.ok(local || (origin.protocol === "https:" && (preview || origin.hostname === production.hostname)));

function get(path, options = {}) {
  return fetch(new URL(path, origin), { redirect: "manual", signal: AbortSignal.timeout(20000), ...options });
}

const pages = ["/", "/feedback.html", "/ahmedabad-live-singer-band.html", "/aniket-unplugged.html"];
for (const path of [...pages, "/admin/login.html"]) {
  const result = await get(path);
  assert.equal(result.status, 200, path);
  const policy = result.headers.get("content-security-policy") || "";
  for (const rule of ["default-src 'none'", "form-action 'none'", "frame-ancestors 'none'", "font-src 'self'"]) {
    assert.ok(policy.includes(rule), path + " missing " + rule);
  }
  assert.equal(result.headers.get("x-content-type-options"), "nosniff");
  if (preview) assert.match(result.headers.get("x-robots-tag"), /noindex/);
  const html = await result.text();
  assert.equal((html.match(/<h1\b/g) || []).length, 1, path);
  if (path.startsWith("/admin/")) {
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.match(result.headers.get("x-robots-tag"), /noindex/);
    assert.match(html, /vendor\/supabase-2\.115\.0\.js/);
  } else {
    assert.ok(html.includes(`rel="canonical" href="${new URL(path, production).href}"`), path);
    assert.match(html, /<meta name="description" content="[^"]+"/);
    assert.ok(html.includes(production.origin + (path === "/aniket-unplugged.html" ? "/assets/media/posters/rail/performance-05.webp" : "/assets/media/images/social-preview.jpg")));
  }
  if (path === "/") {
    assert.match(html, /href="#connect">Check availability/);
    assert.match(html, /data-video="[^"]+\.mp4"/);
    assert.equal(JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@type"], "MusicGroup");
  }
  if (path === "/aniket-unplugged.html") {
    const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@graph"];
    const video = graph.find((item) => item["@type"] === "VideoObject");
    assert.ok(html.includes('src="' + new URL(video.contentUrl).pathname + '"'));
    assert.ok(html.includes('poster="' + new URL(video.thumbnailUrl).pathname + '"'));
    assert.match(html, /<video controls preload="none"/);
  }
  if (path === "/feedback.html") {
    for (const [index, title] of ["Wedding celebration", "Family celebration", "Concert guest"].entries()) {
      const slug = `customer-feedback-0${index + 1}`;
      assert.ok(html.includes(`<h3>${title}</h3>`));
      assert.ok(html.includes(`href="/assets/feedback/videos/${slug}.mp4"`));
      assert.ok(html.includes(`src="/assets/feedback/posters/${slug}.webp"`));
    }
  }
  if (path === "/ahmedabad-live-singer-band.html") {
    assert.match(html, /<h1[^>]*>Live Singer &amp; Band <em>in Ahmedabad<\/em><\/h1>/);
  }
  console.log("PASS", path);
}

const sitemap = await get("/sitemap.xml");
assert.equal(sitemap.status, 200);
const entries = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((entry) => entry[1]);
assert.deepEqual(entries.sort(), pages.map((path) => new URL(path, production).href).sort());
const robots = await get("/robots.txt");
assert.equal(robots.status, 200);
const rules = await robots.text();
assert.ok(rules.includes("Disallow: /admin/") && rules.includes("Sitemap: " + production.origin + "/sitemap.xml"));
const social = await get("/assets/media/images/social-preview.jpg", { method: "HEAD" });
assert.equal(social.status, 200);
assert.match(social.headers.get("content-type"), /image\/jpeg/);
console.log("PASS sitemap, robots and social image");

const asset = await get("/assets/media/videos/performance-01.mp4", { headers: { Range: "bytes=0-31" } });
assert.equal(asset.status, 206, "video seeking");
assert.match(asset.headers.get("content-range") || "", /^bytes 0-31\/\d+$/);
assert.equal((await asset.arrayBuffer()).byteLength, 32);
console.log("PASS video seeking");

const missing = await get("/missing-page-smoke-check");
assert.equal(missing.status, 404);
assert.equal(missing.headers.get("cache-control"), "no-store");
assert.match(missing.headers.get("x-robots-tag"), /noindex/);
assert.match(await missing.text(), /<h1>Page not found<\/h1>/);
console.log("PASS branded 404");
