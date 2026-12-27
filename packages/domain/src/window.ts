/** Default event-time deduplication window in seconds (5 minutes per ADR-01). */
export const DEFAULT_DEDUPE_WINDOW_SECONDS = 300;

/**
 * Floors a UTC `Date` to its deduplication bucket using event time (ADR-01).
 *
 * Returns 12-char `YYYYMMDDHHmm` when `windowSeconds === 300` for backward
 * compatibility with existing Redis keys, and 14-char `YYYYMMDDHHmmss` for any
 * other window size so sub-minute windows never collide.
 */
export function formatDedupeWindow(
  eventTime: Date,
  windowSeconds: number = DEFAULT_DEDUPE_WINDOW_SECONDS,
): string {
  const safeWindowSeconds =
    Number.isFinite(windowSeconds) && windowSeconds > 0
      ? Math.floor(windowSeconds)
      : DEFAULT_DEDUPE_WINDOW_SECONDS;
  const bucketMs = safeWindowSeconds * 1000;
  const floored = new Date(Math.floor(eventTime.getTime() / bucketMs) * bucketMs);

  const year = String(floored.getUTCFullYear()).padStart(4, '0');
  const month = String(floored.getUTCMonth() + 1).padStart(2, '0');
  const day = String(floored.getUTCDate()).padStart(2, '0');
  const hour = String(floored.getUTCHours()).padStart(2, '0');
  const minute = String(floored.getUTCMinutes()).padStart(2, '0');

  if (safeWindowSeconds === DEFAULT_DEDUPE_WINDOW_SECONDS) {
    return `${year}${month}${day}${hour}${minute}`;
  }

  const second = String(floored.getUTCSeconds()).padStart(2, '0');
  return `${year}${month}${day}${hour}${minute}${second}`;
}

/**
 * Floors a UTC `Date` to its 5-minute bucket formatted as `YYYYMMDDHHmm`.
 * Used for `dedupe:{deviceId}:{win5m}` keys per ADR-01 (event time, not server time).
 */
export function formatFiveMinuteWindow(eventTime: Date): string {
  return formatDedupeWindow(eventTime, DEFAULT_DEDUPE_WINDOW_SECONDS);
}
