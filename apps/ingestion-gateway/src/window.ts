/**
 * Floors an ISO 8601 UTC timestamp to its 5-minute bucket formatted as `YYYYMMDDHHmm`.
 * Used for `dedupe:{deviceId}:{win5m}` keys per ADR-01 (event time, not server time).
 */
export function formatFiveMinuteWindow(eventTimeIso: string): string {
  const date = new Date(eventTimeIso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid eventTime ISO string: "${eventTimeIso}"`);
  }

  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hour = String(date.getUTCHours()).padStart(2, '0');
  const minute = String(Math.floor(date.getUTCMinutes() / 5) * 5).padStart(2, '0');

  return `${year}${month}${day}${hour}${minute}`;
}
