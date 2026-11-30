const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LAST_DATE = "9999-12-31";
const LAST_TIMESTAMP = Date.parse(`${LAST_DATE}T00:00:00Z`);

/** @param {unknown} value @returns {boolean} */
export function isValidIsoDate(value) {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Add whole days, keeping the result within the four-digit ISO date contract.
 * @param {string} iso @param {number} days @returns {string}
 */
export function addIsoDays(iso, days) {
  if (!isValidIsoDate(iso) || !Number.isSafeInteger(days) || days < 0) {
    throw new RangeError("invalid_date_offset");
  }
  const timestamp = Date.parse(`${iso}T00:00:00Z`) + days * 86400000;
  return new Date(Math.min(timestamp, LAST_TIMESTAMP)).toISOString().slice(0, 10);
}
