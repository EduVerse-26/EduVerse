'use server';

/**
 * Class attendance. A class can be posted only on its timetable day, inside its window
 * (5 minutes before start until 15 minutes after start, IST), by the timetable faculty, or by the
 * faculty member it was assigned to. All checks run here, on the server.
 * Tables: packages/api/src/migrations/create_timetable_and_attendance.sql
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockStudents, mockFaculty } from '@eduverse/api/src/mock-data';
import { getViewer, type Viewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { getMyTimetableAction } from './timetable-actions';
import { rowToSlot, type SavedSlot } from './timetable-row';
import { attendanceWindow, campusNow, formatMinutes, toMinutes, windowState, type WindowState } from './attendance-rules';
import { notifyUsers } from './notification-store';
import { sendRawMail } from './email-service';
import { attendanceEmail, longDate } from './attendance-email';
import { YEAR_LABELS } from './resource-audience';

type Result<T> = { success: true; data: T } | { success: false; error: string };

const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const MIGRATION_HINT = 'The attendance tables are missing. Run packages/api/src/migrations/RUN_ALL_assessments.sql in the Supabase SQL editor.';

interface Session {
  id: string; slotId: string; date: string; departmentId: string | null; academicYear: number; section: string; period: number | null;
  startTime: string; endTime: string | null; courseId: string | null; courseName: string | null; courseCode: string | null;
  facultyId: string; facultyName: string | null; delegatedTo: string | null; delegatedToName: string | null;
  postedBy: string | null; postedByName: string | null; postedAt: string | null; totalStudents: number; presentCount: number;
}
interface StudentRow { id: string; name: string; rollNumber: string }

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }
const dbError = (e: { code?: string; message?: string }) =>
  ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e.code || '') || /does not exist|could not find the/i.test(e.message || '') ? MIGRATION_HINT : e.message || 'Database error';

// Local development only (no Supabase)
const localSessions: Session[] = [];
const localRecords: { sessionId: string; studentId: string; studentName: string; rollNumber: string; status: 'present' | 'absent' }[] = [];

function rowToSession(r: any): Session {
  return {
    id: r.id, slotId: r.slot_id, date: r.date, departmentId: r.department_id || null, academicYear: r.academic_year, section: r.section,
    period: r.period ?? null, startTime: r.start_time, endTime: r.end_time || null, courseId: r.course_id || null,
    courseName: r.course_name || null, courseCode: r.course_code || null, facultyId: r.faculty_id, facultyName: r.faculty_name || null,
    delegatedTo: r.delegated_to || null, delegatedToName: r.delegated_to_name || null, postedBy: r.posted_by || null,
    postedByName: r.posted_by_name || null, postedAt: r.posted_at || null, totalStudents: r.total_students ?? 0, presentCount: r.present_count ?? 0,
  };
}

// Any teaching period counts, even if the HOD left the course blank (attendance is still by year & section)
const teaches = (s: SavedSlot) => s.type !== 'break' && s.type !== 'free';

async function loadSlot(id: string): Promise<SavedSlot & { departmentId?: string | null } | null> {
  const supabase = db();
  if (!supabase) return (await getMyTimetableAllLocal()).find(s => s.id === id) || null;
  const { data } = await supabase.from('timetable_slots').select('*').eq('id', id).maybeSingle();
  return data ? { ...rowToSlot(data), departmentId: data.department_id } : null;
}

// Local mode keeps the timetable inside timetable-actions; reach it through a viewer-less read
async function getMyTimetableAllLocal(): Promise<(SavedSlot & { departmentId?: string | null })[]> {
  const { mockTimetableSlots } = await import('@eduverse/api/src/mock-data');
  const BATCH_YEAR: Record<string, number> = { '2024': 1, '2023': 2, '2022': 3, '2021': 4 };
  return mockTimetableSlots.map(s => ({
    ...s, academicYear: BATCH_YEAR[s.batch || ''] || 1, departmentId: null,
    facultyId: mockFaculty.find(f => f.id === s.facultyId)?.userId || s.facultyId,
  }));
}

async function sessionsFor(date: string, filter: { slotIds?: string[]; delegatedTo?: string }): Promise<Session[]> {
  const supabase = db();
  if (!supabase) {
    return localSessions.filter(s => s.date === date && (!filter.slotIds || filter.slotIds.includes(s.slotId)) && (!filter.delegatedTo || s.delegatedTo === filter.delegatedTo));
  }
  let q = supabase.from('attendance_sessions').select('*').eq('date', date);
  if (filter.slotIds) { if (!filter.slotIds.length) return []; q = q.in('slot_id', filter.slotIds); }
  if (filter.delegatedTo) q = q.eq('delegated_to', filter.delegatedTo);
  const { data, error } = await q;
  if (error) throw new Error(dbError(error));
  return (data || []).map(rowToSession);
}

async function roster(departmentId: string | null | undefined, academicYear: number, section: string): Promise<StudentRow[]> {
  const supabase = db();
  if (!supabase) {
    return mockStudents
      .filter(s => Math.ceil(s.semester / 2) === academicYear && s.section.toUpperCase() === section.toUpperCase())
      .map(s => ({ id: s.userId, name: s.name, rollNumber: s.rollNumber }));
  }
  let q = supabase.from('profiles').select('id, full_name, roll_number').eq('role', 'student').eq('academic_year', academicYear).ilike('section', section);
  if (departmentId) q = q.eq('department_id', departmentId);
  const { data } = await q;
  return (data || [])
    .map((p: any) => ({ id: p.id, name: p.full_name || 'Student', rollNumber: p.roll_number || '' }))
    .sort((a: StudentRow, b: StudentRow) => (a.rollNumber || a.name).localeCompare(b.rollNumber || b.name, undefined, { numeric: true }));
}

async function departmentFaculty(v: Viewer): Promise<{ id: string; name: string; email: string }[]> {
  const supabase = db();
  if (!supabase) return mockFaculty.filter(f => !v.departmentId || f.departmentId === v.departmentId).map(f => ({ id: f.userId, name: f.name, email: f.email }));
  if (!v.departmentId) return [];
  const { data } = await supabase.from('profiles').select('id, full_name, email').in('role', ['faculty', 'hod']).eq('department_id', v.departmentId).order('full_name');
  return (data || []).map((p: any) => ({ id: p.id, name: p.full_name || 'Faculty', email: p.email || '' }));
}

const staff = (v: Viewer | null) => !!v && (v.role === 'faculty' || v.role === 'hod');

// ------------------------------------------------------------
// Post attendance
// ------------------------------------------------------------

export interface TodayClass {
  slotId: string;
  /** The HOD saved this period without a course; it can't be posted until one is set. */
  missingCourse: boolean;
  courseCode: string;
  courseName: string;
  academicYear: number;
  section: string;
  startTime: string;
  endTime: string;
  room: string | null;
  opensAtLabel: string;
  closesAtLabel: string;
  window: WindowState;
  /** owner = it is on my timetable; delegate = another faculty assigned it to me */
  role: 'owner' | 'delegate';
  ownerName: string | null;
  assignedTo: { id: string; name: string } | null;
  posted: boolean;
  presentCount: number;
  totalStudents: number;
  postedByName: string | null;
  canPost: boolean;
  canAssign: boolean;
}

/** Today's classes for the signed-in faculty member, plus classes assigned to them today. */
export async function getTodayClassesAction(auth: Auth): Promise<Result<{ date: string; weekday: string; nowMinutes: number; classes: TodayClass[] }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (!staff(v)) return { success: false, error: 'Only faculty can post attendance.' };
  const now = campusNow();

  try {
    // Classes saved without a course are listed too (with a message) instead of silently disappearing
    const mine = (await getMyTimetableAction(auth)).filter(s => s.day === now.weekday && s.type !== 'break' && s.type !== 'free');
    const [mySessions, delegatedIn] = await Promise.all([
      sessionsFor(now.date, { slotIds: mine.map(s => s.id) }),
      sessionsFor(now.date, { delegatedTo: v.id }),
    ]);

    const build = (slot: { id: string; courseCode?: string | null; courseName?: string | null; academicYear: number; section: string; startTime: string; endTime: string | null; room?: string | null; ownerName: string | null }, session: Session | undefined, role: 'owner' | 'delegate'): TodayClass => {
      const w = windowState(slot.startTime, now.minutes);
      const { opensAt, closesAt } = attendanceWindow(slot.startTime);
      const posted = !!session?.postedAt;
      const assignedAway = role === 'owner' && !!session?.delegatedTo;
      const missingCourse = !slot.courseCode && !slot.courseName;
      return {
        slotId: slot.id, missingCourse, courseCode: slot.courseCode || '', courseName: slot.courseName || '', academicYear: slot.academicYear, section: slot.section,
        startTime: slot.startTime, endTime: slot.endTime || '', room: slot.room || null,
        opensAtLabel: formatMinutes(opensAt), closesAtLabel: formatMinutes(closesAt), window: w, role, ownerName: slot.ownerName,
        assignedTo: session?.delegatedTo ? { id: session.delegatedTo, name: session.delegatedToName || 'Faculty' } : null,
        posted, presentCount: session?.presentCount ?? 0, totalStudents: session?.totalStudents ?? 0, postedByName: session?.postedByName ?? null,
        canPost: w === 'open' && !assignedAway,
        canAssign: role === 'owner' && !posted && w !== 'closed',
      };
    };

    const classes: TodayClass[] = [
      ...mine.map(s => build(
        { id: s.id, courseCode: s.courseCode, courseName: s.courseName, academicYear: s.academicYear, section: s.section || '', startTime: s.startTime, endTime: s.endTime, room: s.room, ownerName: s.facultyName || null },
        mySessions.find(x => x.slotId === s.id), 'owner')),
      ...delegatedIn.filter(s => !mine.some(m => m.id === s.slotId)).map(s => build(
        { id: s.slotId, courseCode: s.courseCode, courseName: s.courseName, academicYear: s.academicYear, section: s.section, startTime: s.startTime, endTime: s.endTime, room: null, ownerName: s.facultyName },
        s, 'delegate')),
    ].sort((a, b) => a.startTime.localeCompare(b.startTime));

    return { success: true, data: { date: now.date, weekday: now.weekday, nowMinutes: now.minutes, classes } };
  } catch (e: any) {
    return { success: false, error: e?.message || 'Could not load your classes.' };
  }
}

/** Confirms the viewer may post this class right now; returns the slot and today's session. */
async function postingContext(v: Viewer, slotId: string): Promise<Result<{ slot: SavedSlot & { departmentId?: string | null }; session: Session | null; date: string }>> {
  const now = campusNow();
  const slot = await loadSlot(slotId);
  if (!slot || !teaches(slot)) return { success: false, error: 'Class not found.' };
  if (slot.day !== now.weekday) return { success: false, error: 'This class is not scheduled today.' };
  const [session] = await sessionsFor(now.date, { slotIds: [slotId] });
  const allowed = session?.delegatedTo ? session.delegatedTo === v.id : slot.facultyId === v.id;
  if (!allowed) {
    return { success: false, error: session?.delegatedTo && slot.facultyId === v.id ? `You assigned this class to ${session.delegatedToName}.` : 'You are not the faculty for this class.' };
  }
  const w = windowState(slot.startTime, now.minutes);
  if (w !== 'open') {
    const { opensAt, closesAt } = attendanceWindow(slot.startTime);
    return { success: false, error: w === 'upcoming' ? `Attendance opens at ${formatMinutes(opensAt)}.` : `Attendance closed at ${formatMinutes(closesAt)}.` };
  }
  return { success: true, data: { slot, session: session || null, date: now.date } };
}

export interface RosterEntry { id: string; name: string; rollNumber: string; present: boolean }

/** Students of the class, with any marks already saved today. */
export async function getClassRosterAction(auth: Auth, slotId: string): Promise<Result<{ students: RosterEntry[]; closesAtLabel: string; title: string }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !staff(v)) return { success: false, error: NOT_SIGNED_IN };
  const ctx = await postingContext(v, slotId);
  if (!ctx.success) return ctx;
  const { slot, session } = ctx.data;
  const students = await roster(slot.departmentId ?? v.departmentId, slot.academicYear, slot.section || '');

  let present = new Set<string>();
  if (session?.postedAt) {
    const supabase = db();
    present = new Set(supabase
      ? ((await supabase.from('attendance_records').select('student_id').eq('session_id', session.id).eq('status', 'present')).data || []).map((r: any) => r.student_id)
      : localRecords.filter(r => r.sessionId === session.id && r.status === 'present').map(r => r.studentId));
  }
  return {
    success: true,
    data: {
      students: students.map(s => ({ ...s, present: present.has(s.id) })),
      closesAtLabel: formatMinutes(attendanceWindow(slot.startTime).closesAt),
      title: `${slot.courseCode || ''} • ${YEAR_LABELS[slot.academicYear]} • Section ${slot.section}`,
    },
  };
}

/** Saves the class's attendance. Students not in `presentIds` are marked absent. Can be re-saved while the window is open. */
export async function postAttendanceAction(auth: Auth, slotId: string, presentIds: string[]): Promise<Result<{ present: number; total: number }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !staff(v)) return { success: false, error: NOT_SIGNED_IN };
  const ctx = await postingContext(v, slotId);
  if (!ctx.success) return ctx;
  const { slot, session, date } = ctx.data;

  const students = await roster(slot.departmentId ?? v.departmentId, slot.academicYear, slot.section || '');
  if (!students.length) return { success: false, error: 'No students found for this class. Check the students’ year and section.' };
  const ids = new Set(students.map(s => s.id));
  const present = new Set((presentIds || []).filter(id => ids.has(id)));
  const now = new Date().toISOString();

  const sessionFields = {
    slot_id: slot.id, date, department_id: slot.departmentId ?? v.departmentId ?? null, academic_year: slot.academicYear, section: slot.section,
    period: slot.period, start_time: slot.startTime, end_time: slot.endTime, course_id: slot.courseId || null, course_name: slot.courseName || null,
    course_code: slot.courseCode || null, faculty_id: slot.facultyId, faculty_name: slot.facultyName || null,
    delegated_to: session?.delegatedTo || null, delegated_to_name: session?.delegatedToName || null,
    posted_by: v.id, posted_by_name: v.name, posted_at: now, total_students: students.length, present_count: present.size, updated_at: now,
  };

  const supabase = db();
  if (!supabase) {
    const existing = localSessions.find(s => s.slotId === slot.id && s.date === date);
    const s = rowToSession({ ...sessionFields, id: existing?.id || `att-${Date.now().toString(36)}` });
    if (existing) Object.assign(existing, s); else localSessions.push(s);
    for (let i = localRecords.length - 1; i >= 0; i--) if (localRecords[i].sessionId === s.id) localRecords.splice(i, 1);
    students.forEach(st => localRecords.push({ sessionId: s.id, studentId: st.id, studentName: st.name, rollNumber: st.rollNumber, status: present.has(st.id) ? 'present' : 'absent' }));
    return { success: true, data: { present: present.size, total: students.length } };
  }

  const { data: saved, error } = await supabase.from('attendance_sessions').upsert(sessionFields, { onConflict: 'slot_id,date' }).select().single();
  if (error) return { success: false, error: dbError(error) };
  const { error: rErr } = await supabase.from('attendance_records').upsert(
    students.map(st => ({ session_id: saved.id, student_id: st.id, student_name: st.name, roll_number: st.rollNumber, status: present.has(st.id) ? 'present' : 'absent', marked_at: now })),
    { onConflict: 'session_id,student_id' },
  );
  if (rErr) return { success: false, error: dbError(rErr) };
  return { success: true, data: { present: present.size, total: students.length } };
}

// ------------------------------------------------------------
// Assign to another faculty
// ------------------------------------------------------------

export async function getAssignableFacultyAction(auth: Auth): Promise<{ id: string; name: string }[]> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !staff(v)) return [];
  return (await departmentFaculty(v)).filter(f => f.id !== v.id).map(({ id, name }) => ({ id, name }));
}

/** Owner: let another faculty member post today's attendance for this class. */
export async function assignAttendanceAction(auth: Auth, slotId: string, toFacultyId: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !staff(v)) return { success: false, error: NOT_SIGNED_IN };
  const now = campusNow();
  const slot = await loadSlot(slotId);
  if (!slot || !teaches(slot) || slot.facultyId !== v.id) return { success: false, error: 'Only the faculty for this class can assign it.' };
  if (slot.day !== now.weekday) return { success: false, error: 'This class is not scheduled today.' };
  if (windowState(slot.startTime, now.minutes) === 'closed') return { success: false, error: 'Attendance for this class has already closed.' };
  const [session] = await sessionsFor(now.date, { slotIds: [slotId] });
  if (session?.postedAt) return { success: false, error: 'Attendance has already been posted for this class.' };

  const target = (await departmentFaculty(v)).find(f => f.id === toFacultyId);
  if (!target || target.id === v.id) return { success: false, error: 'Choose another faculty member from your department.' };

  const fields = {
    slot_id: slot.id, date: now.date, department_id: slot.departmentId ?? v.departmentId ?? null, academic_year: slot.academicYear, section: slot.section,
    period: slot.period, start_time: slot.startTime, end_time: slot.endTime, course_id: slot.courseId || null, course_name: slot.courseName || null,
    course_code: slot.courseCode || null, faculty_id: v.id, faculty_name: v.name, delegated_to: target.id, delegated_to_name: target.name,
    updated_at: new Date().toISOString(),
  };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('attendance_sessions').upsert(fields, { onConflict: 'slot_id,date' });
    if (error) return { success: false, error: dbError(error) };
  } else {
    const existing = localSessions.find(s => s.slotId === slot.id && s.date === now.date);
    const s = rowToSession({ ...fields, id: existing?.id || `att-${Date.now().toString(36)}` });
    if (existing) Object.assign(existing, s); else localSessions.push(s);
  }

  const { opensAt, closesAt } = attendanceWindow(slot.startTime);
  const what = `${slot.courseCode || 'Class'} ${YEAR_LABELS[slot.academicYear]} Section ${slot.section}`;
  const when = `${formatMinutes(opensAt)} – ${formatMinutes(closesAt)}`;
  await notifyUsers([{ id: target.id, role: 'faculty' }], {
    key: `attendance-assign:${slot.id}:${now.date}`, title: 'Attendance assigned to you', category: 'attendance',
    message: `${v.name} asked you to post attendance for ${what} today (${when}).`, link: '/faculty/attendance/post', replace: true,
  });
  if (target.email) {
    const email = attendanceEmail({
      kind: 'assigned', recipientName: target.name, assignedBy: v.name,
      courseCode: slot.courseCode || '', courseName: slot.courseName || '',
      yearLabel: YEAR_LABELS[slot.academicYear] || `Year ${slot.academicYear}`, section: slot.section || '', room: slot.room,
      classTime: `${formatMinutes(toMinutes(slot.startTime))}${slot.endTime ? ` – ${formatMinutes(toMinutes(slot.endTime))}` : ''}`,
      opensAt: formatMinutes(opensAt), closesAt: formatMinutes(closesAt), dateLabel: longDate(now.date),
    });
    const sent = await sendRawMail({ to: target.email, ...email }).catch((err: any) => ({ success: false, error: err?.message }));
    if (!sent.success) console.error('[attendance] Assignment email failed:', (sent as { error?: string }).error);
  }
  return { success: true, data: null };
}

/** Owner: take the class back before attendance is posted. */
export async function unassignAttendanceAction(auth: Auth, slotId: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !staff(v)) return { success: false, error: NOT_SIGNED_IN };
  const now = campusNow();
  const slot = await loadSlot(slotId);
  if (!slot || slot.facultyId !== v.id) return { success: false, error: 'Only the faculty for this class can do that.' };
  const [session] = await sessionsFor(now.date, { slotIds: [slotId] });
  if (!session?.delegatedTo) return { success: true, data: null };
  if (session.postedAt) return { success: false, error: 'Attendance has already been posted for this class.' };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('attendance_sessions').update({ delegated_to: null, delegated_to_name: null, updated_at: new Date().toISOString() }).eq('id', session.id);
    if (error) return { success: false, error: dbError(error) };
  } else {
    session.delegatedTo = null; session.delegatedToName = null;
  }
  return { success: true, data: null };
}

// ------------------------------------------------------------
// View attendance
// ------------------------------------------------------------

export interface AttendanceClass {
  key: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  academicYear: number;
  section: string;
  sessions: number;
}

const classKey = (courseId: string | null | undefined, year: number, section: string) => `${courseId || ''}|${year}|${section.toUpperCase()}`;

async function visibleSessions(v: Viewer): Promise<Session[]> {
  const supabase = db();
  if (!supabase) return localSessions.filter(s => s.postedAt && (v.role === 'hod' || s.facultyId === v.id || s.postedBy === v.id));
  let q = supabase.from('attendance_sessions').select('*').not('posted_at', 'is', null).order('date', { ascending: false }).limit(2000);
  q = v.role === 'hod' && v.departmentId ? q.eq('department_id', v.departmentId) : q.or(`faculty_id.eq.${v.id},posted_by.eq.${v.id}`);
  const { data, error } = await q;
  if (error) throw new Error(dbError(error));
  return (data || []).map(rowToSession);
}

/** Classes the viewer teaches or has posted for, with how many sessions are recorded. */
export async function getAttendanceClassesAction(auth: Auth): Promise<Result<AttendanceClass[]>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !staff(v)) return { success: false, error: NOT_SIGNED_IN };
  try {
    const [sessions, timetable] = await Promise.all([visibleSessions(v), getMyTimetableAction(auth)]);
    const map = new Map<string, AttendanceClass>();
    for (const s of timetable.filter(teaches)) {
      const key = classKey(s.courseId, s.academicYear, s.section || '');
      if (!map.has(key)) map.set(key, { key, courseId: s.courseId!, courseCode: s.courseCode || '', courseName: s.courseName || '', academicYear: s.academicYear, section: (s.section || '').toUpperCase(), sessions: 0 });
    }
    for (const s of sessions) {
      const key = classKey(s.courseId, s.academicYear, s.section);
      const c = map.get(key) || { key, courseId: s.courseId || '', courseCode: s.courseCode || '', courseName: s.courseName || '', academicYear: s.academicYear, section: s.section.toUpperCase(), sessions: 0 };
      c.sessions++;
      map.set(key, c);
    }
    return { success: true, data: [...map.values()].sort((a, b) => a.academicYear - b.academicYear || a.courseCode.localeCompare(b.courseCode) || a.section.localeCompare(b.section)) };
  } catch (e: any) {
    return { success: false, error: e?.message || 'Could not load classes.' };
  }
}

export interface AttendanceRegister {
  sessions: { id: string; date: string; startTime: string; postedByName: string | null; present: number; total: number }[];
  students: { id: string; name: string; rollNumber: string }[];
  /** sessionId → studentId → present? */
  marks: Record<string, Record<string, boolean>>;
}

/** Date-wise register for one course, year and section. */
export async function getAttendanceRegisterAction(auth: Auth, input: { courseId: string; academicYear: number; section: string }): Promise<Result<AttendanceRegister>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !staff(v)) return { success: false, error: NOT_SIGNED_IN };
  try {
    const key = classKey(input.courseId, input.academicYear, input.section);
    const sessions = (await visibleSessions(v))
      .filter(s => classKey(s.courseId, s.academicYear, s.section) === key)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));

    const supabase = db();
    const records = !sessions.length ? [] : supabase
      ? ((await supabase.from('attendance_records').select('session_id, student_id, student_name, roll_number, status').in('session_id', sessions.map(s => s.id))).data || [])
        .map((r: any) => ({ sessionId: r.session_id, studentId: r.student_id, studentName: r.student_name, rollNumber: r.roll_number, status: r.status }))
      : localRecords.filter(r => sessions.some(s => s.id === r.sessionId));

    const current = await roster(v.departmentId, input.academicYear, input.section);
    const students = new Map(current.map(s => [s.id, s]));
    for (const r of records) if (!students.has(r.studentId)) students.set(r.studentId, { id: r.studentId, name: r.studentName || 'Student', rollNumber: r.rollNumber || '' });

    const marks: AttendanceRegister['marks'] = {};
    for (const r of records) (marks[r.sessionId] ||= {})[r.studentId] = r.status === 'present';

    return {
      success: true,
      data: {
        sessions: sessions.map(s => ({ id: s.id, date: s.date, startTime: s.startTime, postedByName: s.postedByName, present: s.presentCount, total: s.totalStudents })),
        students: [...students.values()].sort((a, b) => (a.rollNumber || a.name).localeCompare(b.rollNumber || b.name, undefined, { numeric: true })),
        marks,
      },
    };
  } catch (e: any) {
    return { success: false, error: e?.message || 'Could not load the register.' };
  }
}
