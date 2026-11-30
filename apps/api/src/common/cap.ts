export function capDecision(
  usedToday: number,
  cap: number,
): { allowed: boolean; remaining: number } {
  if (
    !Number.isFinite(usedToday) ||
    !Number.isFinite(cap) ||
    cap < 0 ||
    usedToday < 0
  ) {
    return { allowed: false, remaining: 0 };
  }
  return { allowed: usedToday < cap, remaining: Math.max(0, cap - usedToday) };
}
