import type { TimetableSlot } from '@eduverse/types';

/** A saved timetable period, with the year of study it belongs to. */
export type SavedSlot = TimetableSlot & { academicYear: number };

export function rowToSlot(r: any): SavedSlot {
  return {
    id: r.id, day: r.day, period: r.period, startTime: r.start_time, endTime: r.end_time, type: r.type,
    courseId: r.course_id || undefined, courseName: r.course_name || undefined, courseCode: r.course_code || undefined,
    facultyId: r.faculty_id || undefined, facultyName: r.faculty_name || undefined, room: r.room || undefined,
    batch: r.batch || undefined, section: r.section, academicYear: r.academic_year,
  };
}

/** One period column of a year's timetable (e.g. Period 1, 09:00–09:50). */
export interface PeriodTime { period: number; startTime: string; endTime: string; isBreak?: boolean }

export const TEACHING_TYPES = ['lecture', 'lab', 'tutorial'];
export const isTeaching = (type?: string) => TEACHING_TYPES.includes(type || 'lecture');

/**
 * Turns a spreadsheet or form time into 'HH:MM' (24-hour), or '' if it can't be read.
 * Accepts '9:00', '09:00:00', '2:30 PM', Excel day fractions (0.375 = 09:00) and Date objects.
 */
export function normalizeTime(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const pad = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return pad(value.getHours(), value.getMinutes());
  if (typeof value === 'number' && Number.isFinite(value)) {
    const mins = Math.round((value % 1) * 24 * 60);
    return mins >= 0 && mins < 24 * 60 ? pad(Math.floor(mins / 60), mins % 60) : '';
  }
  const m = /^\s*(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?\s*$/i.exec(String(value));
  if (!m) return '';
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ampm = m[3]?.toLowerCase().replace(/\./g, '');
  if (ampm) { if (h < 1 || h > 12) return ''; if (ampm === 'pm' && h !== 12) h += 12; if (ampm === 'am' && h === 12) h = 0; }
  return h < 24 && min < 60 ? pad(h, min) : '';
}

const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
/** True when two HH:MM ranges overlap (touching end-to-start does not count). */
export const timesOverlap = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
  mins(aStart) < mins(bEnd) && mins(bStart) < mins(aEnd);
