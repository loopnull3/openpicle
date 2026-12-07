/**
 * Relative time for activity timestamps, in Korean. Values slightly in the future are
 * clock skew and still read "방금"; further future values fall back to a date instead of
 * claiming they just happened.
 */
export function relativeDate(value: string, now = Date.now()): string {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  const diff = now - parsed;
  if (diff < -60_000) return dayLabel(parsed);
  const elapsed = Math.max(0, diff);
  if (elapsed < 60_000) return "방금";
  if (elapsed < 3600_000) return `${Math.floor(elapsed / 60_000)}분 전`;
  if (elapsed < 86400_000) return `${Math.floor(elapsed / 3600_000)}시간 전`;
  const days = Math.floor(elapsed / 86400_000);
  if (days === 1) return "어제";
  if (days < 7) return `${days}일 전`;
  return dayLabel(parsed);
}

function dayLabel(value: number): string {
  return new Date(value).toLocaleDateString("ko-KR", { month: "short", day: "numeric" });
}
