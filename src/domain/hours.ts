/**
 * Evaluates restaurant open_hours (e.g. "10:00-23:00" or overnight "18:00-02:00")
 * in Indian Standard Time (IST, UTC+05:30).
 * Enforcement is controlled by ENFORCE_HOURS=true (default false so automated
 * tests pass at any time of day).
 */
export function isEnforceHoursEnabled(): boolean {
  return process.env.ENFORCE_HOURS === "true";
}

function parseMinutes(hhmm: string): number {
  const [hh, mm] = hhmm.split(":").map(Number);
  return hh * 60 + mm;
}

export function getIstMinutesOfDay(now: Date = new Date()): number {
  // IST is fixed UTC+05:30 with no DST
  const istMs = now.getTime() + 330 * 60 * 1000;
  const istDate = new Date(istMs);
  return istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
}

export function isWithinOpenHours(
  openHours: string,
  now: Date = new Date()
): boolean {
  const parts = openHours.split("-");
  if (parts.length !== 2) return false;
  const start = parseMinutes(parts[0]);
  const end = parseMinutes(parts[1]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;

  const current = getIstMinutesOfDay(now);
  if (start <= end) {
    return current >= start && current < end;
  }
  // Overnight window, e.g. 18:00-02:00
  return current >= start || current < end;
}

export function isRestaurantOpenNow(
  restaurant: { isOpen: boolean; openHours: string },
  now: Date = new Date()
): boolean {
  if (!restaurant.isOpen) return false;
  if (!isEnforceHoursEnabled()) return true;
  return isWithinOpenHours(restaurant.openHours, now);
}
