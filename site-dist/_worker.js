// This is a public static-file adapter. Booking and admin authorization remain in Supabase.
// Keep these routes and policies aligned with the reviewed Express server.
const PUBLIC_FILES = [
  "index.html", "feedback.html", "ahmedabad-live-singer-band.html", "robots.txt", "sitemap.xml",
  "admin/index.html", "admin/login.html", "admin/enquiries.html", "admin/approved.html",
  "admin/denied.html", "admin/calendar.html", "admin/css/admin.css",
  "admin/js/core.js", "admin/js/login.js", "admin/js/app.js",
  "admin/vendor/supabase-2.120.0.js",
  "js/supabase-config.js", "js/catalog.js", "js/validators.js", "js/main.js",
  "js/media.js", "js/booking.js", "js/feedback.js",
  "css/style.css", "css/site.css", "css/redesign.css", "css/media.css", "css/local-seo.css",
  "css/identity.css", "css/feedback.css", "css/booking.css",
];

const ASSET_PATH = /^\/assets\/(?:icons\/[A-Za-z0-9_-]+\.svg|media\/(?:images|posters|videos)\/(?:aistudio\/)?[A-Za-z0-9_-]+\.(?:webp|mp4)|aistudio\/[A-Za-z0-9_-]+\.(?:MP4|MOV))$/;

const files = new Map(PUBLIC_FILES.map((file) => [`/${file}`, `/${file}`]));
files.set("/", "/index.html");
files.set("/admin/", "/admin/index.html");
const redirects = new Map([
  ["/index", "/"], ["/index.html", "/"], ["/admin", "/admin/"],
  ["/admin/index", "/admin/"], ["/admin/index.html", "/admin/"],
]);
for (const route of files.keys()) {
  if (route.endsWith(".html") && !redirects.has(route.slice(0, -5))) {
    redirects.set(route.slice(0, -5), route);
  }
}

const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'none'", "script-src 'self'", "script-src-attr 'none'",
    "style-src 'self' https://fonts.googleapis.com", "style-src-attr 'none'",
    "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data:", "media-src 'self'",
    "connect-src 'self' https://ynhjbeuwfbdsrmzbpeiy.supabase.co",
    "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

function finish(request, response, cacheControl = "no-store") {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  headers.set("Cache-Control", cacheControl);
  headers.delete("X-Powered-By");
  return new Response(request.method === "HEAD" ? null : response.body, {
    status: response.status, statusText: response.statusText, headers,
  });
}

const message = (request, text, status, headers = {}) => finish(request,
  new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...headers } }));

function createHandler(assetMode) {
  if (!["pages", "workers"].includes(assetMode)) throw new Error("Unknown asset mode");
  return {
    async fetch(request, env) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return message(request, "Method not allowed", 405, { Allow: "GET, HEAD" });
      }
      const url = new URL(request.url);
      const route = url.pathname;
      if (redirects.has(route)) {
        return finish(request, new Response(null, {
          status: 308, headers: { Location: redirects.get(route) + url.search },
        }));
      }
      const asset = ASSET_PATH.test(route);
      const file = files.get(route) ?? (asset ? route : null);
      if (!file) return message(request, "Not found", 404);

      // Pages serves HTML from clean internal URLs; the browser keeps the canonical .html URL.
      // Workers disables its HTML redirects and receives the exact file path instead.
      if (assetMode === "pages" && file.endsWith("/index.html")) {
        url.pathname = file.slice(0, -10);
      } else {
        url.pathname = assetMode === "pages" && file.endsWith(".html") ? file.slice(0, -5) : file;
      }
      try {
        const response = await env.ASSETS.fetch(new Request(url, request));
        if (response.status === 404) return message(request, "Not found", 404);
        if (response.status === 416) {
          const contentRange = response.headers.get("Content-Range");
          return message(request, "Request failed", 416, contentRange ? { "Content-Range": contentRange } : {});
        }
        if (![200, 206, 304].includes(response.status)) return message(request, "Request failed", 502);
        const cache = route.startsWith("/admin/") ? "no-store" : asset ? "public, max-age=604800" : "no-cache";
        const result = finish(request, response, cache);
        if (asset && /\.(?:mp4|MP4|MOV)$/.test(route)) result.headers.set("Content-Type", "video/mp4");
        return result;
      } catch {
        // No upstream exception detail is returned or logged.
        return message(request, "Request failed", 502);
      }
    },
  };
}

export default createHandler("pages");
