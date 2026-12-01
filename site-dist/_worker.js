// Cloudflare Pages static adapter with strict CSP, cache policy, and byte-range video seeking.
const PUBLIC_FILES = [
  "admin/approved.html",
  "admin/calendar.html",
  "admin/css/admin.css",
  "admin/denied.html",
  "admin/enquiries.html",
  "admin/index.html",
  "admin/js/app.js",
  "admin/js/core.js",
  "admin/js/login.js",
  "admin/login.html",
  "admin/vendor/supabase-2.115.0.js",
  "ahmedabad-live-singer-band.html",
  "css/booking.css",
  "css/fonts.css",
  "css/public-theme.css",
  "css/components.css",
  "css/feedback.css",
  "css/foundation.css",
  "css/identity.css",
  "css/inquiry-chat.css",
  "css/local-seo.css",
  "css/media.css",
  "css/motion.css",
  "css/pages/feedback.css",
  "css/pages/home.css",
  "css/pages/local.css",
  "css/redesign.css",
  "css/style.css",
  "feedback.html",
  "aniket-unplugged.html",
  "index.html",
  "js/booking.js",
  "js/feedback.js",
  "js/gallery.js",
  "js/inquiry-chat.js",
  "js/main.js",
  "js/media.js",
  "js/motion.js",
  "js/shell.js",
  "js/supabase-config.js",
  "robots.txt",
  "sitemap.xml"
];
const ASSET_FILES = new Set([
  "/assets/fonts/dm-sans-LICENSE.txt",
  "/assets/fonts/dm-sans-latin.woff2",
  "/assets/fonts/playfair-display-LICENSE.txt",
  "/assets/fonts/playfair-display-italic-latin.woff2",
  "/assets/fonts/playfair-display-latin.woff2",
  "/assets/media/images/aniket-live-mobile-480.webp",
  "/assets/media/images/aniket-live-mobile-800.webp",
  "/assets/media/images/aniket-live-480.webp",
  "/assets/media/images/aniket-live-800.webp",
  "/assets/media/images/aniket-live-1280.webp",
  "/assets/media/images/social-preview.jpg",
  "/assets/feedback/posters/customer-feedback-01.webp",
  "/assets/feedback/posters/customer-feedback-02.webp",
  "/assets/feedback/posters/customer-feedback-03.webp",
  "/assets/feedback/videos/customer-feedback-01.mp4",
  "/assets/feedback/videos/customer-feedback-02.mp4",
  "/assets/feedback/videos/customer-feedback-03.mp4",
  "/assets/icons/favicon.svg",
  "/assets/icons/logo-full.svg",
  "/assets/icons/logo-mark.svg",
  "/assets/media/images/aniket-hero-1200.webp",
  "/assets/media/images/aniket-hero-1600.webp",
  "/assets/media/images/aniket-hero-1960.webp",
  "/assets/media/images/aniket-hero-480.webp",
  "/assets/media/images/aniket-hero-768.webp",
  "/assets/media/images/aniket-portrait-480.webp",
  "/assets/media/images/aniket-portrait-768.webp",
  "/assets/media/images/aniket-portrait-895.webp",
  "/assets/media/images/aniket-profile-1024.webp",
  "/assets/media/images/aniket-profile-256.webp",
  "/assets/media/images/aniket-profile-512.webp",
  "/assets/media/images/aniket-profile-768.webp",
  "/assets/media/images/band-live-1200.webp",
  "/assets/media/images/band-live-1600.webp",
  "/assets/media/images/band-live-1920.webp",
  "/assets/media/images/band-live-768.webp",
  "/assets/media/images/crowd-live-1179.webp",
  "/assets/media/images/crowd-live-480.webp",
  "/assets/media/images/crowd-live-768.webp",
  "/assets/media/images/rail/performance-photo-01.webp",
  "/assets/media/images/rail/performance-photo-02.webp",
  "/assets/media/posters/performance-01.webp",
  "/assets/media/posters/performance-02.webp",
  "/assets/media/posters/performance-03.webp",
  "/assets/media/posters/performance-04.webp",
  "/assets/media/posters/rail/performance-01.webp",
  "/assets/media/posters/rail/performance-02.webp",
  "/assets/media/posters/rail/performance-03.webp",
  "/assets/media/posters/rail/performance-04.webp",
  "/assets/media/posters/rail/performance-05.webp",
  "/assets/media/posters/rail/performance-06.webp",
  "/assets/media/posters/rail/performance-07.webp",
  "/assets/media/posters/rail/performance-08.webp",
  "/assets/media/posters/rail/performance-09.webp",
  "/assets/media/videos/performance-01.mp4",
  "/assets/media/videos/performance-02.mp4",
  "/assets/media/videos/performance-03.mp4",
  "/assets/media/videos/performance-04.mp4",
  "/assets/media/videos/rail/performance-01.mp4",
  "/assets/media/videos/rail/performance-02.mp4",
  "/assets/media/videos/rail/performance-03.mp4",
  "/assets/media/videos/rail/performance-04.mp4",
  "/assets/media/videos/rail/performance-05.mp4",
  "/assets/media/videos/rail/performance-06.mp4",
  "/assets/media/videos/rail/performance-07.mp4",
  "/assets/media/videos/rail/performance-08.mp4",
  "/assets/media/videos/rail/performance-09.mp4"
]);
const VIDEO_SIZES = {"/assets/feedback/videos/customer-feedback-01.mp4":23872452,"/assets/feedback/videos/customer-feedback-02.mp4":14962946,"/assets/feedback/videos/customer-feedback-03.mp4":4525880,"/assets/media/videos/performance-01.mp4":8622149,"/assets/media/videos/performance-02.mp4":6485680,"/assets/media/videos/performance-03.mp4":2895583,"/assets/media/videos/performance-04.mp4":2055839,"/assets/media/videos/rail/performance-01.mp4":8101978,"/assets/media/videos/rail/performance-02.mp4":14525233,"/assets/media/videos/rail/performance-03.mp4":12311351,"/assets/media/videos/rail/performance-04.mp4":16668047,"/assets/media/videos/rail/performance-05.mp4":5823024,"/assets/media/videos/rail/performance-06.mp4":10762165,"/assets/media/videos/rail/performance-07.mp4":17543031,"/assets/media/videos/rail/performance-08.mp4":11898927,"/assets/media/videos/rail/performance-09.mp4":6073300};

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

const BASE_HEADERS = {
  "X-Permitted-Cross-Domain-Policies": "none",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "accelerometer=(), autoplay=(self), camera=(), display-capture=(), encrypted-media=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=(), xr-spatial-tracking=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=31536000",
};

const sharedPolicy = [
  "default-src 'none'", "script-src 'self'", "script-src-attr 'none'",
  "style-src 'self'", "style-src-attr 'none'", "font-src 'self'", "img-src 'self' data:",
  "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'none'",
  "upgrade-insecure-requests",
];
const project = "https://ynhjbeuwfbdsrmzbpeiy.supabase.co";
const PUBLIC_CSP = [...sharedPolicy, "media-src 'self'",
  `connect-src 'self' ${project}/functions/v1/get-availability ${project}/functions/v1/create-enquiry`,
].join("; ");
const ADMIN_CSP = [...sharedPolicy, "media-src 'none'", `connect-src 'self' ${project}`].join("; ");

function finish(request, response, route, cacheControl = "no-store") {
  const headers = new Headers(response.headers);
  const isAdmin = route.startsWith("/admin/");
  for (const [name, value] of Object.entries(BASE_HEADERS)) headers.set(name, value);
  if (isAdmin) headers.set("Referrer-Policy", "no-referrer");
  headers.set("Content-Security-Policy", isAdmin ? ADMIN_CSP : PUBLIC_CSP);
  headers.set("Cache-Control", cacheControl);
  const preview = new URL(request.url).hostname.endsWith(".aniketmusic.pages.dev");
  headers.set("X-Robots-Tag", isAdmin || preview || response.status >= 400
    ? "noindex, nofollow, noarchive" : "all, max-image-preview:large");
  headers.delete("X-Powered-By");
  return new Response(request.method === "HEAD" ? null : response.body, {
    status: response.status, statusText: response.statusText, headers,
  });
}

const message = (request, text, status, route = "/", headers = {}) => finish(request,
  new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...headers } }), route);

async function notFound(request, env, route) {
  try {
    const asset = await env.ASSETS.fetch(new Request(new URL("/404", request.url), { method: request.method }));
    if (asset.status === 200 || asset.status === 404) {
      return finish(request, new Response(asset.body, {
        status: 404, headers: { "Content-Type": "text/html; charset=utf-8" },
      }), route);
    }
  } catch { /* Keep the status accurate if the error page is unavailable. */ }
  return message(request, "Not found", 404, route);
}

function sliceStream(body, start, end) {
  const reader = body.getReader();
  let offset = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) throw new Error("Incomplete asset body");
          const previous = offset;
          offset += value.byteLength;
          if (offset <= start) continue;
          const chunk = value.subarray(Math.max(0, start - previous), Math.min(value.byteLength, end + 1 - previous));
          if (chunk.byteLength) controller.enqueue(chunk);
          if (offset > end) {
            controller.close();
            void reader.cancel().catch(() => {});
            reader.releaseLock();
          }
          return;
        }
      } catch (error) {
        controller.error(error);
        void reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    },
    async cancel(reason) {
      try { await reader.cancel(reason); } finally { reader.releaseLock(); }
    },
  });
}

function applyVideoRange(request, response, builtSize) {
  if (response.status !== 200 || response.headers.get("Content-Encoding")) return response;
  const declaredSize = response.headers.get("Content-Length");
  const size = declaredSize === null ? builtSize : Number(declaredSize);
  if (!Number.isSafeInteger(size) || size < 0) return response;
  const headers = new Headers(response.headers);
  headers.set("Content-Length", String(size));
  headers.set("Accept-Ranges", "bytes");
  const full = () => new Response(response.body, { status: 200, headers });
  const rangeHeader = request.headers.get("Range");
  if (!rangeHeader) return full();

  const ifRange = request.headers.get("If-Range");
  if (ifRange) {
    const etag = response.headers.get("ETag");
    const modified = response.headers.get("Last-Modified");
    const matches = ifRange.startsWith('"')
      ? ifRange === etag
      : !ifRange.startsWith("W/") && modified && Number.isFinite(Date.parse(ifRange)) && Date.parse(modified) <= Date.parse(ifRange);
    if (!matches) return full();
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!range || (!range[1] && !range[2])) return full();
  const first = range[1] ? Number(range[1]) : null;
  const last = range[2] ? Number(range[2]) : null;
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return full();
  const start = first === null ? Math.max(0, size - last) : first;
  const end = first === null || last === null ? size - 1 : Math.min(last, size - 1);
  if (size === 0 || start >= size || end < start) {
    void response.body?.cancel().catch(() => {});
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  if (request.method !== "HEAD" && !response.body) return full();
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  if (request.method === "HEAD") {
    void response.body?.cancel().catch(() => {});
    return new Response(null, { status: 206, headers });
  }
  return new Response(sliceStream(response.body, start, end), { status: 206, headers });
}

export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return message(request, "Method not allowed", 405, "/", { Allow: "GET, HEAD" });
    }
    const url = new URL(request.url);
    const route = url.pathname;
    if (redirects.has(route)) {
      return finish(request, new Response(null, {
        status: 308, headers: { Location: redirects.get(route) + url.search },
      }), route);
    }
    const isAsset = ASSET_FILES.has(route);
    const isVideo = isAsset && route.endsWith(".mp4");
    const file = files.get(route) ?? (isAsset ? route : null);
    if (!file) return notFound(request, env, route);

    if (file.endsWith("/index.html")) {
      url.pathname = file.slice(0, -10);
    } else {
      url.pathname = file.endsWith(".html") ? file.slice(0, -5) : file;
    }
    try {
      const assetRequest = new Request(url, request);
      if (isVideo) assetRequest.headers.set("Accept-Encoding", "identity");
      let response = await env.ASSETS.fetch(assetRequest);
      if (isVideo) response = applyVideoRange(request, response, VIDEO_SIZES[route]);
      if (response.status === 404) return notFound(request, env, route);
      if (response.status === 416) {
        const contentRange = response.headers.get("Content-Range");
        return message(request, "Request failed", 416, route, contentRange ? { "Content-Range": contentRange } : {});
      }
      if (![200, 206, 304].includes(response.status)) return message(request, "Request failed", 502, route);
      const cache = route.startsWith("/admin/") ? "no-store" : isAsset ? "public, max-age=604800" : "no-cache";
      const result = finish(request, response, route, cache);
      if (isVideo) result.headers.set("Content-Type", "video/mp4");
      return result;
    } catch {
      return message(request, "Request failed", 502, route);
    }
  },
};
