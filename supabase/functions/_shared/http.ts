export class RequestError extends Error {
  status: number;
  code: string;
  retryAfter?: number;
  constructor(status: number, code: string, retryAfter?: number) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export function adminOrigins(): string[] {
  const development = Deno.env.get("APP_ENV") === "development";
  const raw = Deno.env.get("ADMIN_ALLOWED_ORIGINS");
  if (!raw) throw new RequestError(503, "cors_not_configured");
  const origins = raw.split(",").map((value) => value.trim());
  if (!origins.length || origins.some((origin) => {
    try {
      const url = new URL(origin);
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      return url.origin !== origin || url.username !== "" || url.password !== "" ||
        url.hostname.includes("*") || (local && !development) ||
        (url.protocol !== "https:" && !(development && local && url.protocol === "http:"));
    } catch { return true; }
  })) throw new RequestError(503, "cors_not_configured");
  return origins;
}

export function requestContext(req: Request, method: "POST" | "GET", privileged = false) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, idempotency-key",
    "Access-Control-Allow-Methods": `${method}, OPTIONS`,
    "Access-Control-Expose-Headers": "Retry-After",
  };
  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });
  const failure = (error: unknown) => error instanceof RequestError
    ? json({ ok: false, error: error.code, ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}) },
      error.status, error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {})
    : json({ ok: false, error: "server_error" }, 500);
  let early: Response | undefined;
  try {
    if (privileged) {
      headers.Vary = "Origin";
      const origins = adminOrigins();
      const origin = req.headers.get("origin");
      // Bearer-authenticated server clients may omit Origin. This never skips auth.
      if (origin !== null && !origins.includes(origin)) throw new RequestError(403, "origin_not_allowed");
      if (origin !== null) headers["Access-Control-Allow-Origin"] = origin;
    } else headers["Access-Control-Allow-Origin"] = "*";
    if (req.method === "OPTIONS") {
      const requested = req.headers.get("access-control-request-method");
      const requestedHeaders = (req.headers.get("access-control-request-headers") ?? "")
        .toLowerCase().split(",").map((value) => value.trim()).filter(Boolean);
      if (requested && requested !== method) throw new RequestError(405, "method_not_allowed");
      if (requestedHeaders.some((value) => !headers["Access-Control-Allow-Headers"].split(", ").includes(value))) {
        throw new RequestError(403, "header_not_allowed");
      }
      early = new Response(null, { status: 204, headers });
    } else if (req.method !== method) early = json({ ok: false, error: "method_not_allowed" }, 405, { Allow: `${method}, OPTIONS` });
  } catch (error) { early = failure(error); }
  return { json, failure, early };
}

export async function readJson(req: Request, maxBytes = 16_000, timeoutMs = 10_000): Promise<Record<string, unknown>> {
  const mediaType = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") throw new RequestError(415, "unsupported_media_type");
  if (!req.body) throw new RequestError(400, "invalid_json");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RequestError(408, "request_timeout")), timeoutMs);
  });
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new RequestError(413, "payload_too_large");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestError && error.code === "request_timeout") {
      await reader.cancel().catch(() => {});
    }
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let body: unknown;
  try { body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new RequestError(400, "invalid_json"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new RequestError(400, "invalid_input");
  return body as Record<string, unknown>;
}

const CONTROL_SINGLE_RE = /[\u0000-\u001F\u007F]/;
const CONTROL_MULTI_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function hasControlChars(value: unknown, multiline = false): boolean {
  return typeof value === "string" && (multiline ? CONTROL_MULTI_RE : CONTROL_SINGLE_RE).test(value);
}

export function countDigits(value: string): number {
  return value.replace(/\D/g, "").length;
}

export function allowedFields(body: Record<string, unknown>, fields: string[]): void {
  if (Object.keys(body).some((key) => !fields.includes(key))) throw new RequestError(400, "forbidden_field");
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function idempotencyKey(req: Request): string {
  const key = req.headers.get("idempotency-key") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
    throw new RequestError(400, "invalid_idempotency_key");
  }
  return key.toLowerCase();
}
