// Read-only smoke check for this site's Pages production and preview deployments.
import assert from "node:assert/strict";

const production = new URL("https://aniketmusic.pages.dev");
const origin = new URL(process.argv[2] || production);
assert.equal(origin.protocol, "https:");
assert.ok(origin.hostname === production.hostname || origin.hostname.endsWith("." + production.hostname));

for (const page of ["/", "/feedback.html", "/ahmedabad-live-singer-band.html", "/admin/login.html"]) {
  const result = await fetch(new URL(page, origin), { redirect: "manual", signal: AbortSignal.timeout(20000) });
  assert.equal(result.status, 200, page);
  assert.match(result.headers.get("content-security-policy") || "", /form-action 'none'/, page);
  const html = await result.text();
  if (page.startsWith("/admin/")) {
    assert.equal(result.headers.get("cache-control"), "no-store", page);
    assert.match(html, /\/admin\/vendor\/supabase-2\.120\.0\.js/);
  } else {
    assert.ok(html.includes(`rel="canonical" href="${new URL(page, production).href}"`), page);
  }
  console.log("PASS", page);
}

const asset = await fetch(new URL("/assets/media/videos/performance-01.mp4", origin), {
  headers: { Range: "bytes=0-31" }, signal: AbortSignal.timeout(20000),
});
assert.equal(asset.status, 206, "video seeking");
assert.match(asset.headers.get("content-range") || "", /^bytes 0-31\/\d+$/);
assert.equal((await asset.arrayBuffer()).byteLength, 32);
console.log("PASS video seeking");
