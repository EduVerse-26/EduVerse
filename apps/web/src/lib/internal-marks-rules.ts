/**
 * Internal marks scheme (out of 40). Pure logic, safe to import on the server and in the browser.
 *
 *   Mid          20  from Mid 1 and Mid 2 (each out of 20): (higher × 3/2 + lower × 1/2) ÷ 2, rounded up
 *   Assignment   10  average of Assignment 1 and Assignment 2 (each out of 10), rounded up
 *   Pedagogy      5  entered by faculty
 *   Attendance    5  from the student's attendance % in the course (see ATTENDANCE_BANDS)
 *   Total        40
 *
 * Faculty enter only Mid 1, Mid 2, Assignment 1, Assignment 2 and Pedagogy; everything else is calculated.
 */

export const ENTRY_LIMITS = { mid1: 20, mid2: 20, assignment1: 10, assignment2: 10, pedagogy: 5 } as const;
export type EntryField = keyof typeof ENTRY_LIMITS;
export const ENTRY_FIELDS = Object.keys(ENTRY_LIMITS) as EntryField[];
export const ENTRY_LABELS: Record<EntryField, string> = {
  mid1: 'Mid 1', mid2: 'Mid 2', assignment1: 'Assignment 1', assignment2: 'Assignment 2', pedagogy: 'Pedagogy',
};

export const MAX = { mid: 20, assignment: 10, pedagogy: 5, attendance: 5, total: 40 } as const;

/**
 * Weight of the better mid and of the other mid: higher × 3/2 + lower × 1/2, then ÷ 2 so the
 * result stays out of 20 (3/2 + 1/2 = 2). Same as higher × 3/4 + lower × 1/4.
 */
export const MID_WEIGHTS = { higher: 3 / 2, lower: 1 / 2, divideBy: 2 } as const;
export const MID_RULE = '(Higher mid × 3/2 + lower mid × 1/2) ÷ 2, rounded up';

/** Attendance % → marks (out of 5). Checked from the top; below the last band = 0. */
export const ATTENDANCE_BANDS: { min: number; marks: number; label: string }[] = [
  { min: 90, marks: 5, label: '≥ 90%' },
  { min: 80, marks: 4, label: '80% – 89.99%' },
  { min: 75, marks: 3, label: '75% – 79.99%' },
  { min: 66, marks: 2, label: '66% – 74.99%' },
];

export type MarkEntry = Record<EntryField, number | null>;

export interface InternalMarks extends MarkEntry {
  /** Out of 20; null until both mids are entered. */
  mid: number | null;
  /** Out of 10; null until both assignments are entered. */
  assignment: number | null;
  /** Out of 5; null when no classes have been held yet. */
  attendance: number | null;
  attendancePercent: number | null;
  /** Out of 40: the sum of the parts available so far. */
  total: number | null;
  /** All four parts are known. */
  complete: boolean;
}

/** Rounds up to a whole mark (19.3 → 20), ignoring floating-point noise (19.0000001 stays 19). */
export const roundUp = (n: number) => Math.ceil(Math.round(n * 1000) / 1000);

export function midMarks(mid1: number | null, mid2: number | null): number | null {
  if (mid1 === null || mid2 === null) return null;
  const hi = Math.max(mid1, mid2), lo = Math.min(mid1, mid2);
  return Math.min(MAX.mid, roundUp((hi * MID_WEIGHTS.higher + lo * MID_WEIGHTS.lower) / MID_WEIGHTS.divideBy));
}

export function assignmentMarks(a1: number | null, a2: number | null): number | null {
  if (a1 === null || a2 === null) return null;
  return Math.min(MAX.assignment, roundUp((a1 + a2) / 2));
}

export function attendanceMarks(percentage: number | null): number | null {
  if (percentage === null || !Number.isFinite(percentage)) return null;
  return ATTENDANCE_BANDS.find(b => percentage >= b.min)?.marks ?? 0;
}

/** `attendance` = classes held and attended in this course (null/0 held = not known yet). */
export function computeInternal(e: MarkEntry, attendance: { held: number; present: number } | null): InternalMarks {
  const attendancePercent = attendance && attendance.held > 0 ? (attendance.present / attendance.held) * 100 : null;
  const mid = midMarks(e.mid1, e.mid2);
  const assignment = assignmentMarks(e.assignment1, e.assignment2);
  const att = attendanceMarks(attendancePercent);
  const parts = [mid, assignment, e.pedagogy, att];
  const known = parts.filter((p): p is number => p !== null);
  return {
    ...e,
    mid, assignment, attendance: att,
    // Shown to 2 decimals, cut down (never rounded up past a band line); the marks use the exact value
    attendancePercent: attendancePercent === null ? null : Math.floor((attendance!.present * 10000) / attendance!.held) / 100,
    total: known.length ? known.reduce((a, b) => a + b, 0) : null,
    complete: known.length === parts.length,
  };
}

/** Returns an error message, or null when every entered mark is within range. */
export function validateEntry(e: Partial<MarkEntry>): string | null {
  for (const f of ENTRY_FIELDS) {
    const v = e[f];
    if (v === null || v === undefined) continue;
    if (!Number.isFinite(v) || v < 0 || v > ENTRY_LIMITS[f]) return `${ENTRY_LABELS[f]} marks must be between 0 and ${ENTRY_LIMITS[f]}.`;
  }
  return null;
}
