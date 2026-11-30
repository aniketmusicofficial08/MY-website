export class BodyReadError extends Error {
  /** @param {string} code @param {number} status */
  constructor(code, status) {
    super(code);
    this.status = status;
  }
}

/** Read bounded UTF-8 JSON without buffering an unbounded request body.
 * @param {Pick<Request, "headers" | "body">} request
 * @param {{ maxBytes?: number, timeoutMs?: number }} options
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readJsonObject(request, { maxBytes = 16_000, timeoutMs = 10_000 } = {}) {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    void request.body?.cancel().catch(() => {});
    throw new BodyReadError("payload_too_large", 413);
  }
  if (!request.body) throw new BodyReadError("invalid_json", 400);

  const reader = request.body.getReader();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new BodyReadError("request_timeout", 408)), timeoutMs);
  });
  try {
    const chunks = [];
    let size = 0;
    while (true) {
      const result = await Promise.race([reader.read(), deadline]);
      if (result.done) break;
      size += result.value.byteLength;
      if (size > maxBytes) throw new BodyReadError("payload_too_large", 413);
      if (result.value.byteLength) chunks.push(result.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new BodyReadError("invalid_json", 400);
    }
    return body;
  } catch (error) {
    if (error instanceof BodyReadError) throw error;
    throw new BodyReadError("invalid_json", 400);
  } finally {
    clearTimeout(timer);
    // Do not await cancellation: a stalled source must not prolong the deadline.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
