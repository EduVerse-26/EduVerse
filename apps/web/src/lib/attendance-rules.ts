/**
 * Attendance timing rules. Pure logic. Class times are campus local time (IST).
 * The window opens 5 minutes before the class starts and closes 15 minutes after it starts.
 */

export const OPEN_BEFORE_MIN = 5;
export const CLOSE_AFTER_MIN = 15;
export const CAMPUS_TIME_ZONE = 'Asia/Kolkata';

export type WindowState = 'upcoming' | 'open' | 'closed';

/** 'HH:MM' (or 'H:MM') → minutes after midnight; NaN if invalid. */
export function toMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return NaN;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : NaN;
}

export function formatMinutes(total: number): string {
  const t = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(t / 60), m = t % 60;
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function attendanceWindow(startTime: string) {
  const start = toMinutes(startTime);
  return { opensAt: start - OPEN_BEFORE_MIN, closesAt: start + CLOSE_AFTER_MIN };
}

export function windowState(startTime: string, nowMinutes: number): WindowState {
  const { opensAt, closesAt } = attendanceWindow(startTime);
  if (Number.isNaN(opensAt)) return 'closed';
  if (nowMinutes < opensAt) return 'upcoming';
  return nowMinutes <= closesAt ? 'open' : 'closed';
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Campus-local date ('YYYY-MM-DD'), weekday ('monday') and minutes after midnight for an instant. */
export function campusNow(at: Date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: CAMPUS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'long',
    }).formatToParts(at).map(p => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: String(parts.weekday).toLowerCase(),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    weekdayIndex: WEEKDAYS.indexOf(String(parts.weekday).toLowerCase()),
  };
}

/** Exact percentage (not rounded), for rules such as the 75 % at-risk line; 0 when there is nothing to count. */
export const exactPercent = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

/**
 * Percentage for display, to 2 decimals; 0 when there is nothing to count.
 * Cut down rather than rounded, so a shown value never reaches a line the exact value is
 * below (74.996 % shows as 74.99 %, not 75 %).
 */
export const percent = (part: number, whole: number) => (whole > 0 ? Math.floor((part * 10000) / whole) / 100 : 0);
