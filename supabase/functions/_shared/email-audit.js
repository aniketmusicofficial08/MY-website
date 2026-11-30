/** Record an email outcome without turning an already committed action into a failure.
 * @param {{ rpc: (name: string, payload: Record<string, unknown>) => PromiseLike<{ error: unknown }> }} client
 * @param {"record_email_attempt" | "log_email_retry"} rpcName
 * @param {Record<string, unknown>} payload
 * @returns {Promise<boolean>}
 */
export async function recordEmailAudit(client, rpcName, payload) {
  try {
    const { error } = await client.rpc(rpcName, payload);
    if (!error) return true;
  } catch {
    // Returned database errors and transport failures share the same safe diagnostic.
  }
  console.error("email_audit_write_failed", rpcName);
  return false;
}
