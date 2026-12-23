/**
 * Floors a UTC `Date` to its 5-minute bucket formatted as `YYYYMMDDHHmm`.
 * Used for `dedupe:{deviceId}:{win5m}` keys per ADR-01 (event time, not server time).
 */
export function formatFiveMinuteWindow(eventTime: Date): string {
  const year = String(eventTime.getUTCFullYear()).padStart(4, '0');
  const month = String(eventTime.getUTCMonth() + 1).padStart(2, '0');
  const day = String(eventTime.getUTCDate()).padStart(2, '0');
  const hour = String(eventTime.getUTCHours()).padStart(2, '0');
  const minute = String(Math.floor(eventTime.getUTCMinutes() / 5) * 5).padStart(2, '0');

  return `${year}${month}${day}${hour}${minute}`;
}
