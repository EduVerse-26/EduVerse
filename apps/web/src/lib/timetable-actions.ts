'use server';

/**
 * Saved weekly timetable. HODs edit their department's classes; faculty read their own periods.
 * Table: packages/api/src/migrations/create_timetable_and_attendance.sql
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockTimetableSlots, mockFaculty } from '@eduverse/api/src/mock-data';
import type { DayOfWeek, TimetableSlot, WeeklyTimetable } from '@eduverse/types';
import { getViewer, type Viewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { toMinutes } from './attendance-rules';
import { isTeaching, normalizeTime, rowToSlot, timesOverlap, type PeriodTime, type SavedSlot } from './timetable-row';

type Result<T> = { success: true; data: T } | { success: false; error: string };

const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const HOD_ONLY = 'Only the HOD can change the timetable.';
const MIGRATION_HINT = 'The timetable table is missing. Run packages/api/src/migrations/RUN_ALL_assessments.sql in the Supabase SQL editor.';
const DAYS: DayOfWeek[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }
const dbError = (e: { code?: string; message?: string }) =>
  ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e.code || '') || /does not exist|could not find the/i.test(e.message || '') ? MIGRATION_HINT : e.message || 'Database error';

// Local development only: the sample timetable, with batch mapped to a year
const BATCH_YEAR: Record<string, number> = { '2024': 1, '2023': 2, '2022': 3, '2021': 4 };
const localSlots: (SavedSlot & { departmentId: string | null })[] = mockTimetableSlots.map(s => ({
  ...s, academicYear: BATCH_YEAR[s.batch || ''] || 1, departmentId: null,
  facultyId: mockFaculty.find(f => f.id === s.facultyId)?.userId || s.facultyId,
}));

const SLOT_TYPES = ['lecture', 'lab', 'tutorial', 'break', 'free'];

/** Normalises times in place and returns an error message, or null when the slot is valid. */
function validateSlot(s: Partial<TimetableSlot>): string | null {
  if (!s.day || !DAYS.includes(s.day)) return 'Choose a valid day.';
  if (!Number.isInteger(s.period) || (s.period as number) < 1) return 'Choose a valid period.';
  if (s.type && !SLOT_TYPES.includes(s.type)) return 'Choose a valid slot type.';
  s.startTime = normalizeTime(s.startTime);
  s.endTime = normalizeTime(s.endTime);
  if (!s.startTime || !s.endTime) return 'Start and end times must look like 09:00.';
  if (toMinutes(s.endTime) <= toMinutes(s.startTime)) return 'End time must be after start time.';
  if (isTeaching(s.type)) {
    if (!s.courseId) return 'Choose a course for this class.';
    if (!s.facultyId) return 'Choose the faculty member who teaches this class.';
  }
  return null;
}

const YEAR_NAME = ['', '1st Year', '2nd Year', '3rd Year', '4th Year'];
const DAY_NAME = (d: string) => d.charAt(0).toUpperCase() + d.slice(1);

type DaySlot = SavedSlot & { departmentId: string | null };

/** Every department's slots on one day, for clash checks (faculty and rooms are shared across departments). */
async function slotsOnDay(day: string): Promise<DaySlot[]> {
  const supabase = db();
  if (!supabase) return localSlots.filter(s => s.day === day);
  const { data } = await supabase.from('timetable_slots').select('*').eq('day', day);
  return (data || []).map((r: any) => ({ ...rowToSlot(r), departmentId: r.department_id ?? null }));
}

const roomName = (r?: string) => String(r || '').trim().replace(/\s+/g, ' ').toUpperCase();
const deptLabel = (o: DaySlot, mine: string | null) => (o.departmentId === mine ? '' : ' in another department');

/**
 * Stops two classes in the same cell, one faculty member teaching two classes at once (in any
 * department), and one room holding two classes at once (in any department).
 * `pending` holds other slots being saved in the same request (Excel import).
 */
async function findClash(v: Viewer, academicYear: number, section: string, s: Partial<TimetableSlot>, excludeId?: string, pending: SavedSlot[] = [], replacingClass = false): Promise<string | null> {
  const mine = v.departmentId || null;
  const existing = (await slotsOnDay(s.day!)).filter(o => o.id !== excludeId
    && !(replacingClass && o.departmentId === mine && o.academicYear === academicYear && o.section === section));
  const others: DaySlot[] = [...existing, ...pending.filter(o => o.day === s.day).map(o => ({ ...o, departmentId: mine }))];
  const sameCell = others.find(o => o.departmentId === mine && o.academicYear === academicYear && o.section === section && o.period === s.period);
  if (sameCell) return `${DAY_NAME(s.day!)} period ${s.period} already has ${sameCell.courseCode || sameCell.type}. Edit that slot instead.`;
  if (!isTeaching(s.type)) return null;
  const overlapping = others.filter(o => isTeaching(o.type) && timesOverlap(s.startTime!, s.endTime!, o.startTime, o.endTime));
  if (s.facultyId) {
    const busy = overlapping.find(o => o.facultyId === s.facultyId);
    if (busy) {
      return `${s.facultyName || 'This faculty member'} already teaches ${busy.courseCode || 'a class'} for ${YEAR_NAME[busy.academicYear] || 'another year'} Section ${busy.section}${deptLabel(busy, mine)} on ${DAY_NAME(s.day!)} ${busy.startTime}–${busy.endTime}.`;
    }
  }
  const room = roomName(s.room);
  if (room) {
    const taken = overlapping.find(o => roomName(o.room) === room);
    if (taken) {
      return `Room ${s.room!.trim()} is already used by ${taken.courseCode || 'a class'} for ${YEAR_NAME[taken.academicYear] || 'another year'} Section ${taken.section}${deptLabel(taken, mine)} on ${DAY_NAME(s.day!)} ${taken.startTime}–${taken.endTime}.`;
    }
  }
  return null;
}

const toRow = (s: Partial<TimetableSlot>, v: Viewer, academicYear: number, section: string) => {
  const teaching = s.type !== 'break' && s.type !== 'free';
  return {
    department_id: v.departmentId || null, academic_year: academicYear, section, batch: s.batch || null,
    day: s.day, period: s.period, start_time: s.startTime, end_time: s.endTime, type: s.type || 'lecture',
    course_id: teaching ? s.courseId || null : null, course_name: teaching ? s.courseName || null : null,
    course_code: teaching ? s.courseCode || null : null, faculty_id: teaching ? s.facultyId || null : null,
    faculty_name: teaching ? s.facultyName || null : null, room: teaching ? s.room || null : null,
    updated_at: new Date().toISOString(),
  };
};

const validYear = (y: number) => Number.isInteger(y) && y >= 1 && y <= 4;

/** One class's week (HOD and department faculty). */
export async function getClassTimetableAction(auth: Auth, academicYear: number, section: string, batch: string): Promise<WeeklyTimetable & { error?: string }> {
  const empty: WeeklyTimetable = { batch, section, semester: academicYear * 2 - 1, slots: [] };
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { ...empty, error: NOT_SIGNED_IN };
  if (v.role === 'student' || !validYear(academicYear)) return empty;
  const supabase = db();
  if (!supabase) return { ...empty, slots: localSlots.filter(s => s.academicYear === academicYear && s.section === section) };
  let q = supabase.from('timetable_slots').select('*').eq('academic_year', academicYear).eq('section', section);
  q = v.departmentId ? q.eq('department_id', v.departmentId) : q.is('department_id', null);
  const { data, error } = await q.order('day').order('period');
  if (error) { console.error('[timetable]', dbError(error)); return { ...empty, error: dbError(error) }; }
  return { ...empty, slots: (data || []).map(rowToSlot) };
}

async function hod(auth: Auth): Promise<Result<Viewer>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'hod') return { success: false, error: HOD_ONLY };
  return { success: true, data: v };
}

export async function createTimetableSlotAction(auth: Auth, academicYear: number, slot: Omit<TimetableSlot, 'id'>): Promise<Result<SavedSlot>> {
  const h = await hod(auth);
  if (!h.success) return h;
  const err = validateSlot(slot) || (validYear(academicYear) ? null : 'Invalid year.') || (slot.section ? null : 'Choose a section.');
  if (err) return { success: false, error: err };
  const clash = await findClash(h.data, academicYear, slot.section!, slot);
  if (clash) return { success: false, error: clash };
  const row = toRow(slot, h.data, academicYear, slot.section!);
  const supabase = db();
  if (!supabase) {
    const created = { ...rowToSlot({ ...row, id: `slot-${Date.now().toString(36)}` }), departmentId: row.department_id };
    localSlots.push(created);
    return { success: true, data: created };
  }
  const { data, error } = await supabase.from('timetable_slots').insert(row).select().single();
  if (error) return { success: false, error: dbError(error) };
  return { success: true, data: rowToSlot(data) };
}

export async function updateTimetableSlotAction(auth: Auth, id: string, academicYear: number, updates: Partial<TimetableSlot>): Promise<Result<SavedSlot>> {
  const h = await hod(auth);
  if (!h.success) return h;
  const supabase = db();
  const current = supabase
    ? await supabase.from('timetable_slots').select('*').eq('id', id).maybeSingle().then((r: { data: any }) => (r.data ? rowToSlot(r.data) : null))
    : localSlots.find(s => s.id === id) || null;
  if (!current) return { success: false, error: 'Slot not found.' };
  const merged = { ...current, ...updates };
  const err = validateSlot(merged);
  if (err) return { success: false, error: err };
  const clash = await findClash(h.data, academicYear, merged.section || current.section!, merged, id);
  if (clash) return { success: false, error: clash };
  const row = toRow(merged, h.data, academicYear, merged.section || current.section!);
  if (!supabase) {
    const i = localSlots.findIndex(s => s.id === id);
    localSlots[i] = { ...rowToSlot({ ...row, id }), departmentId: row.department_id };
    return { success: true, data: localSlots[i] };
  }
  let q = supabase.from('timetable_slots').update(row).eq('id', id);
  q = h.data.departmentId ? q.eq('department_id', h.data.departmentId) : q;
  const { data, error } = await q.select().maybeSingle();
  if (error) return { success: false, error: dbError(error) };
  if (!data) return { success: false, error: 'Slot not found.' };
  return { success: true, data: rowToSlot(data) };
}

export async function deleteTimetableSlotAction(auth: Auth, id: string): Promise<Result<null>> {
  const h = await hod(auth);
  if (!h.success) return h;
  const supabase = db();
  if (!supabase) { const i = localSlots.findIndex(s => s.id === id); if (i !== -1) localSlots.splice(i, 1); return { success: true, data: null }; }
  let q = supabase.from('timetable_slots').delete().eq('id', id);
  q = h.data.departmentId ? q.eq('department_id', h.data.departmentId) : q;
  const { error } = await q;
  if (error) return { success: false, error: dbError(error) };
  return { success: true, data: null };
}

/** Replaces a whole class's week (Excel import). */
export async function replaceClassTimetableAction(auth: Auth, academicYear: number, section: string, batch: string, slots: Omit<TimetableSlot, 'id'>[]): Promise<Result<SavedSlot[]>> {
  const h = await hod(auth);
  if (!h.success) return h;
  if (!validYear(academicYear) || !section) return { success: false, error: 'Invalid class.' };
  const accepted: SavedSlot[] = [];
  for (const s of slots) {
    const where = `${DAY_NAME(s.day || '')} period ${s.period}`;
    const err = validateSlot(s);
    if (err) return { success: false, error: `${where}: ${err}` };
    const clash = await findClash(h.data, academicYear, section, s, undefined, accepted, true);
    if (clash) return { success: false, error: `${where}: ${clash}` };
    accepted.push({ ...s, id: '', section, academicYear } as SavedSlot);
  }
  const rows = slots.map(s => toRow({ ...s, batch }, h.data, academicYear, section));
  const supabase = db();
  if (!supabase) {
    for (let i = localSlots.length - 1; i >= 0; i--) if (localSlots[i].academicYear === academicYear && localSlots[i].section === section) localSlots.splice(i, 1);
    const created = rows.map((r, i) => ({ ...rowToSlot({ ...r, id: `slot-${Date.now().toString(36)}-${i}` }), departmentId: r.department_id }));
    localSlots.push(...created);
    return { success: true, data: created };
  }
  let del = supabase.from('timetable_slots').delete().eq('academic_year', academicYear).eq('section', section);
  del = h.data.departmentId ? del.eq('department_id', h.data.departmentId) : del.is('department_id', null);
  const { error: dErr } = await del;
  if (dErr) return { success: false, error: dbError(dErr) };
  if (!rows.length) return { success: true, data: [] };
  const { data, error } = await supabase.from('timetable_slots').insert(rows).select();
  if (error) return { success: false, error: dbError(error) };
  return { success: true, data: (data || []).map(rowToSlot) };
}

/** Faculty (or HOD): every period they teach, across all classes. */
export async function getMyTimetableAction(auth: Auth): Promise<SavedSlot[]> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || v.role === 'student') return [];
  const supabase = db();
  if (!supabase) return localSlots.filter(s => s.facultyId === v.id);
  const { data, error } = await supabase.from('timetable_slots').select('*').eq('faculty_id', v.id).order('day').order('start_time');
  if (error) { console.error('[timetable]', dbError(error)); return []; }
  return (data || []).map(rowToSlot);
}

// ------------------------------------------------------------
// Period timings per year (Configure Times)
// ------------------------------------------------------------

const localPeriods = new Map<string, PeriodTime[]>();
const periodsKey = (v: Viewer, year: number) => `${v.departmentId || ''}:${year}`;

function cleanPeriods(periods: PeriodTime[]): Result<PeriodTime[]> {
  if (!Array.isArray(periods) || !periods.length) return { success: false, error: 'Add at least one period.' };
  if (periods.length > 15) return { success: false, error: 'A day can have at most 15 periods.' };
  const out: PeriodTime[] = [];
  for (const p of periods) {
    const startTime = normalizeTime(p.startTime), endTime = normalizeTime(p.endTime);
    if (!Number.isInteger(p.period) || p.period < 1) return { success: false, error: 'Each period needs a number.' };
    if (!startTime || !endTime) return { success: false, error: `Period ${p.period}: times must look like 09:00.` };
    if (toMinutes(endTime) <= toMinutes(startTime)) return { success: false, error: `Period ${p.period}: end time must be after start time.` };
    out.push({ period: p.period, startTime, endTime, ...(p.isBreak ? { isBreak: true } : {}) });
  }
  out.sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
  if (new Set(out.map(p => p.period)).size !== out.length) return { success: false, error: 'Two periods have the same number.' };
  for (let i = 1; i < out.length; i++) {
    if (toMinutes(out[i].startTime) < toMinutes(out[i - 1].endTime)) {
      return { success: false, error: `Period ${out[i - 1].period} (${out[i - 1].startTime}–${out[i - 1].endTime}) overlaps period ${out[i].period}.` };
    }
  }
  return { success: true, data: out };
}

/** Saved period timings for every year of the viewer's department (missing years use the defaults). */
export async function getPeriodTimesAction(auth: Auth): Promise<Result<Record<number, PeriodTime[]>>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const supabase = db();
  if (!supabase) {
    const out: Record<number, PeriodTime[]> = {};
    for (const y of [1, 2, 3, 4]) { const p = localPeriods.get(periodsKey(v, y)); if (p) out[y] = p; }
    return { success: true, data: out };
  }
  let q = supabase.from('timetable_settings').select('academic_year, periods');
  q = v.departmentId ? q.eq('department_id', v.departmentId) : q.eq('department_id', '');
  const { data, error } = await q;
  if (error) return { success: false, error: dbError(error) };
  return { success: true, data: Object.fromEntries((data || []).map((r: { academic_year: number; periods: PeriodTime[] }) => [r.academic_year, r.periods])) };
}

/**
 * Saves a year's period timings. Classes that were on a period's old default time
 * move to its new time (classes given a custom time keep it), so attendance windows stay right.
 */
export async function savePeriodTimesAction(auth: Auth, academicYear: number, periods: PeriodTime[], previous: PeriodTime[]): Promise<Result<{ periods: PeriodTime[]; movedClasses: number }>> {
  const h = await hod(auth);
  if (!h.success) return h;
  if (!validYear(academicYear)) return { success: false, error: 'Invalid year.' };
  const cleaned = cleanPeriods(periods);
  if (!cleaned.success) return cleaned;
  const v = h.data;
  const changes = cleaned.data
    .map(p => ({ p, old: (previous || []).find(o => o.period === p.period) }))
    .filter(({ p, old }) => old && (normalizeTime(old.startTime) !== p.startTime || normalizeTime(old.endTime) !== p.endTime));

  const supabase = db();
  let movedClasses = 0;
  if (!supabase) {
    localPeriods.set(periodsKey(v, academicYear), cleaned.data);
    for (const { p, old } of changes) {
      for (const s of localSlots) {
        if (s.academicYear === academicYear && s.departmentId === (v.departmentId || null) && s.period === p.period
          && s.startTime === normalizeTime(old!.startTime) && s.endTime === normalizeTime(old!.endTime)) {
          s.startTime = p.startTime; s.endTime = p.endTime; movedClasses++;
        }
      }
    }
    return { success: true, data: { periods: cleaned.data, movedClasses } };
  }

  const { error } = await supabase.from('timetable_settings').upsert({
    department_id: v.departmentId || '', academic_year: academicYear, periods: cleaned.data, updated_at: new Date().toISOString(),
  }, { onConflict: 'department_id,academic_year' });
  if (error) return { success: false, error: dbError(error) };

  for (const { p, old } of changes) {
    let q = supabase.from('timetable_slots')
      .update({ start_time: p.startTime, end_time: p.endTime, updated_at: new Date().toISOString() })
      .eq('academic_year', academicYear).eq('period', p.period)
      .eq('start_time', normalizeTime(old!.startTime)).eq('end_time', normalizeTime(old!.endTime));
    q = v.departmentId ? q.eq('department_id', v.departmentId) : q.is('department_id', null);
    const { data } = await q.select('id');
    movedClasses += data?.length || 0;
  }
  return { success: true, data: { periods: cleaned.data, movedClasses } };
}

/** Student: their own class's week (year & section from their profile) and that year's period timings. */
export async function getStudentTimetableAction(auth: Auth): Promise<Result<{ academicYear: number | null; section: string | null; slots: SavedSlot[]; periods: PeriodTime[] }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const year = v.academicYear ?? null, section = v.section ?? null;
  if (!year || !section) return { success: true, data: { academicYear: year, section, slots: [], periods: [] } };
  const supabase = db();
  let slots: SavedSlot[];
  let saved: Record<number, PeriodTime[]> = {};
  if (!supabase) {
    slots = localSlots.filter(s => s.academicYear === year && (s.section || '').toUpperCase() === section.toUpperCase());
    for (const y of [1, 2, 3, 4]) { const p = localPeriods.get(periodsKey(v, y)); if (p) saved[y] = p; }
  } else {
    let q = supabase.from('timetable_slots').select('*').eq('academic_year', year).ilike('section', section);
    q = v.departmentId ? q.eq('department_id', v.departmentId) : q.is('department_id', null);
    const { data, error } = await q.order('day').order('period');
    if (error) return { success: false, error: dbError(error) };
    slots = (data || []).map(rowToSlot);
    let sq = supabase.from('timetable_settings').select('academic_year, periods');
    sq = v.departmentId ? sq.eq('department_id', v.departmentId) : sq.eq('department_id', '');
    const { data: s } = await sq;
    saved = Object.fromEntries((s || []).map((r: { academic_year: number; periods: PeriodTime[] }) => [r.academic_year, r.periods]));
  }
  // 2nd–4th year share timings: fall back to any saved year in that group
  const group = year >= 2 ? [4, 3, 2] : [1];
  let periods = saved[year]?.length ? saved[year] : group.map(y => saved[y]).find(p => p?.length) || [];
  if (!periods.length) {
    // Nothing configured: use the periods that appear in the timetable itself
    const seen = new Map<number, PeriodTime>();
    for (const s of slots) if (!seen.has(s.period)) seen.set(s.period, { period: s.period, startTime: s.startTime, endTime: s.endTime, isBreak: s.type === 'break' });
    periods = [...seen.values()].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
  }
  // Show classes in periods that were later removed from the configuration too
  for (const s of slots) if (!periods.some(p => p.period === s.period)) periods = [...periods, { period: s.period, startTime: s.startTime, endTime: s.endTime }];
  periods = [...periods].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
  return { success: true, data: { academicYear: year, section, slots, periods } };
}
