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
  // Multiple or malformed ranges may be ignored under HTTP; browsers use a single video range.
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

function createHandler(assetMode, videoSizes = {}) {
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
      const video = asset && /\.(?:mp4|MP4|MOV)$/.test(route);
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
        const assetRequest = new Request(url, request);
        if (video) assetRequest.headers.set("Accept-Encoding", "identity");
        let response = await env.ASSETS.fetch(assetRequest);
        if (video) response = applyVideoRange(request, response, videoSizes[route]);
        if (response.status === 404) return message(request, "Not found", 404);
        if (response.status === 416) {
          const contentRange = response.headers.get("Content-Range");
          return message(request, "Request failed", 416, contentRange ? { "Content-Range": contentRange } : {});
        }
        if (![200, 206, 304].includes(response.status)) return message(request, "Request failed", 502);
        const cache = route.startsWith("/admin/") ? "no-store" : asset ? "public, max-age=604800" : "no-cache";
        const result = finish(request, response, cache);
        if (video) result.headers.set("Content-Type", "video/mp4");
        return result;
      } catch {
        // No upstream exception detail is returned or logged.
        return message(request, "Request failed", 502);
      }
    },
  };
}

export default createHandler("pages", {"/assets/media/videos/aistudio/IMG_0312_e92a27ed.mp4":20872327,"/assets/media/videos/aistudio/IMG_0973_986db769.mp4":13093049,"/assets/media/videos/aistudio/IMG_3513_4e0452bf.mp4":16632507,"/assets/media/videos/aistudio/IMG_3771_f5329697.mp4":13896087,"/assets/media/videos/aistudio/IMG_3795_2ebf93f3.mp4":11726773,"/assets/media/videos/aistudio/IMG_6166_73d3606e.mp4":24784249,"/assets/media/videos/aistudio/IMG_7859_3dbb913a-web.mp4":9173549,"/assets/media/videos/aistudio/IMG_9847_9583c713-web.mp4":15822548,"/assets/media/videos/performance-01.mp4":8622149,"/assets/media/videos/performance-02.mp4":6485680,"/assets/media/videos/performance-03.mp4":2895583,"/assets/media/videos/performance-04.mp4":2055839,"/assets/aistudio/IMG_3771_f5329697.MP4":13896087,"/assets/aistudio/IMG_0312_e92a27ed.MP4":20872327,"/assets/aistudio/IMG_0973_986db769.MP4":13093049,"/assets/aistudio/IMG_3795_2ebf93f3.MP4":11726773,"/assets/aistudio/IMG_3513_4e0452bf.MOV":16632507,"/assets/aistudio/IMG_6166_73d3606e.MP4":24784249,"/assets/aistudio/IMG_7859_3dbb913a.MOV":9173549,"/assets/aistudio/IMG_9847_9583c713.MP4":15822548});
