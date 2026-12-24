'use server';

/**
 * Performance analytics and internal marks, all computed from real records:
 * attendance (attendance_records), assignments (graded submissions), quizzes (submitted attempts),
 * coding exams (best score per problem) and internal marks entered by faculty.
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { getViewer, type Viewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { percent, exactPercent } from './attendance-rules';
import { computeInternal, validateEntry, ENTRY_FIELDS, type InternalMarks, type MarkEntry } from './internal-marks-rules';

type Result<T> = { success: true; data: T } | { success: false; error: string };
const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const MARKS_MIGRATION = 'The marks table needs updating. Run packages/api/src/migrations/update_internal_marks_scheme.sql in the Supabase SQL editor.';
const MARKS_COLUMNS = 'mid1, mid2, assignment1, assignment2, pedagogy';
const isMarksSchemaError = (e: any) => !!e && /internal_marks|mid1|mid2|assignment1|assignment2|pedagogy|PGRST205|PGRST204|42P01|42703/i.test(`${e.code} ${e.message}`);
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
const toEntry = (m: any): MarkEntry => Object.fromEntries(ENTRY_FIELDS.map(f => [f, num(m?.[f])])) as MarkEntry;

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }
async function rows<T = any>(q: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  try { const { data, error } = await q; return error ? [] : data || []; } catch { return []; }
}
async function inChunks<T = any>(ids: string[], fetch: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 200) out.push(...await rows<T>(fetch(ids.slice(i, i + 200))));
  return out;
}
const avg = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
const clampPct = (n: number) => Math.max(0, Math.min(100, n));
const MONTH = (iso: string) => (iso || '').slice(0, 7); // YYYY-MM
const monthLabel = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

// ------------------------------------------------------------
// Core: everything graded or marked for a set of students
// ------------------------------------------------------------

interface CourseBucket { held: number; present: number; assignment: number[]; quiz: number[]; coding: number[]; marks: MarkEntry | null }
interface StudentData {
  courses: Map<string, CourseBucket>;
  /** Dated results for trend charts. */
  scores: { at: string; pct: number }[];
  attendance: { at: string; present: boolean }[];
}
interface CourseInfo { code: string; name: string }

async function collect(supabase: any, studentIds: string[]): Promise<{ data: Map<string, StudentData>; courseInfo: Map<string, CourseInfo> }> {
  const data = new Map<string, StudentData>();
  const courseInfo = new Map<string, CourseInfo>();
  const get = (sid: string) => { let d = data.get(sid); if (!d) { d = { courses: new Map(), scores: [], attendance: [] }; data.set(sid, d); } return d; };
  const bucket = (sid: string, courseKey: string) => {
    const d = get(sid); let b = d.courses.get(courseKey);
    if (!b) { b = { held: 0, present: 0, assignment: [], quiz: [], coding: [], marks: null }; d.courses.set(courseKey, b); }
    return b;
  };
  const note = (key: string, code?: string | null, name?: string | null) => { if (!courseInfo.has(key) && (code || name)) courseInfo.set(key, { code: code || '', name: name || code || 'Course' }); };
  if (!studentIds.length) return { data, courseInfo };

  // Attendance
  const records = await inChunks<any>(studentIds, c => supabase.from('attendance_records').select('session_id, student_id, status').in('student_id', c));
  const sessions = await inChunks<any>([...new Set(records.map(r => r.session_id))], c => supabase.from('attendance_sessions').select('id, course_id, course_code, course_name, date').in('id', c));
  const sById = new Map(sessions.map(s => [s.id, s]));
  for (const r of records) {
    const s = sById.get(r.session_id); if (!s) continue;
    const key = s.course_id || `code:${s.course_code || 'none'}`;
    note(key, s.course_code, s.course_name || (s.course_id ? null : 'Course not set'));
    const b = bucket(r.student_id, key); b.held++; if (r.status === 'present') b.present++;
    get(r.student_id).attendance.push({ at: s.date, present: r.status === 'present' });
  }

  // Assignments (graded)
  const subs = await inChunks<any>(studentIds, c => supabase.from('assignment_submissions').select('student_id, assignment_id, marks, evaluated_at, submitted_at').in('student_id', c).not('marks', 'is', null));
  const asg = await inChunks<any>([...new Set(subs.map(s => s.assignment_id))], c => supabase.from('assignments').select('id, course_id, course_code, course_name, max_marks').in('id', c));
  const aById = new Map(asg.map(a => [a.id, a]));
  for (const s of subs) {
    const a = aById.get(s.assignment_id); if (!a) continue;
    const pct = clampPct((s.marks / (a.max_marks || 100)) * 100);
    const key = a.course_id || `code:${a.course_code || 'none'}`; note(key, a.course_code, a.course_name);
    bucket(s.student_id, key).assignment.push(pct);
    get(s.student_id).scores.push({ at: s.evaluated_at || s.submitted_at, pct });
  }

  // Quizzes (submitted)
  const attempts = await inChunks<any>(studentIds, c => supabase.from('quiz_attempts').select('student_id, quiz_id, percentage, score, total_points, submitted_at').in('student_id', c).not('submitted_at', 'is', null));
  const qz = await inChunks<any>([...new Set(attempts.map(a => a.quiz_id))], c => supabase.from('quizzes').select('id, course_id, course_code, course_name').in('id', c));
  const qById = new Map(qz.map(q => [q.id, q]));
  for (const a of attempts) {
    const q = qById.get(a.quiz_id); if (!q) continue;
    const raw = a.percentage ?? (a.total_points ? (a.score / a.total_points) * 100 : NaN);
    if (!Number.isFinite(raw)) continue;
    const pct = clampPct(raw);
    const key = q.course_id || `code:${q.course_code || 'none'}`; note(key, q.course_code, q.course_name);
    bucket(a.student_id, key).quiz.push(pct);
    get(a.student_id).scores.push({ at: a.submitted_at, pct });
  }

  // Coding exams: best score per problem, summed per exam
  const code = await inChunks<any>(studentIds, c => supabase.from('code_submissions').select('student_id, exam_id, problem_id, score, max_score, submitted_at').in('student_id', c));
  const best = new Map<string, { score: number; max: number; at: string }>();
  for (const c of code) {
    const k = `${c.student_id}|${c.exam_id}|${c.problem_id}`;
    const p = best.get(k);
    if (!p || (c.score || 0) > p.score) best.set(k, { score: c.score || 0, max: c.max_score || 0, at: c.submitted_at });
  }
  const perExam = new Map<string, { score: number; max: number; at: string }>();
  for (const [k, v] of best) {
    const [sid, exam] = k.split('|'); const ek = `${sid}|${exam}`;
    const e = perExam.get(ek) || { score: 0, max: 0, at: '' };
    e.score += v.score; e.max += v.max; if (v.at > e.at) e.at = v.at; perExam.set(ek, e);
  }
  const exams = await inChunks<any>([...new Set([...perExam.keys()].map(k => k.split('|')[1]))], c => supabase.from('coding_exams').select('id, course_id, course_code, course_name').in('id', c));
  const eById = new Map(exams.map(e => [e.id, e]));
  for (const [k, v] of perExam) {
    if (!v.max) continue;
    const [sid, examId] = k.split('|'); const e = eById.get(examId); if (!e) continue;
    const pct = clampPct((v.score / v.max) * 100);
    const key = e.course_id || `code:${e.course_code || 'none'}`; note(key, e.course_code, e.course_name);
    bucket(sid, key).coding.push(pct);
    get(sid).scores.push({ at: v.at, pct });
  }

  // Internal marks entered by faculty (the out-of-40 totals are calculated from these and attendance)
  const marks = await inChunks<any>(studentIds, c => supabase.from('internal_marks').select(`student_id, course_id, course_code, course_name, ${MARKS_COLUMNS}`).in('student_id', c));
  for (const m of marks) {
    const entry = toEntry(m);
    if (ENTRY_FIELDS.every(f => entry[f] === null)) continue;
    note(m.course_id, m.course_code, m.course_name);
    bucket(m.student_id, m.course_id).marks = entry;
  }

  // Fill in names for courses only known by id
  const unknown = [...new Set([...data.values()].flatMap(d => [...d.courses.keys()]))].filter(k => !k.startsWith('code:') && !courseInfo.get(k)?.name);
  if (unknown.length) for (const c of await inChunks<any>(unknown, ch => supabase.from('courses').select('id, code, name').in('id', ch))) courseInfo.set(c.id, { code: c.code, name: c.name });
  return { data, courseInfo };
}

/** One student's overall score: average of every graded item (assignments, quizzes, coding). */
const overallScore = (d?: StudentData) => avg(d ? [...d.courses.values()].flatMap(b => [...b.assignment, ...b.quiz, ...b.coding]) : []);
/** Overall attendance: `exact` for the at-risk rule, `shown` (2 decimals) for display. */
const overallAttendance = (d?: StudentData): { exact: number; shown: number } | null => {
  if (!d) return null;
  const held = [...d.courses.values()].reduce((a, b) => a + b.held, 0);
  if (!held) return null;
  const present = [...d.courses.values()].reduce((a, b) => a + b.present, 0);
  return { exact: exactPercent(present, held), shown: percent(present, held) };
};
/** Below this exact attendance percentage a student is flagged at risk. */
const AT_RISK_ATTENDANCE = 75;

function monthly<T>(items: T[], at: (t: T) => string, value: (group: T[]) => number) {
  const groups = new Map<string, T[]>();
  for (const it of items) { const m = MONTH(at(it)); if (!m) continue; groups.set(m, [...(groups.get(m) || []), it]); }
  return [...groups.keys()].sort().slice(-6).map(m => ({ month: monthLabel(m), percentage: value(groups.get(m)!) }));
}

// ------------------------------------------------------------
// Student: my performance
// ------------------------------------------------------------

export interface SubjectRow {
  courseKey: string; courseCode: string; courseName: string;
  attendance: number | null; held: number;
  assignmentAvg: number | null; quizAvg: number | null; codingAvg: number | null;
  /** Internal marks out of 40 (Mid 20 + Assignment 10 + Pedagogy 5 + Attendance 5); null when nothing is entered. */
  internal: InternalMarks | null;
  overall: number | null;         // average of all graded items for the course
}

export interface StudentPerformance {
  overallAttendance: number | null;
  overallScore: number | null;
  gradedItems: number;
  trend: 'improving' | 'declining' | 'stable';
  attendanceTrend: { month: string; percentage: number }[];
  marksTrend: { month: string; percentage: number }[];
  subjects: SubjectRow[];
}

function subjectRows(d: StudentData | undefined, courseInfo: Map<string, CourseInfo>): SubjectRow[] {
  if (!d) return [];
  return [...d.courses.entries()].map(([key, b]) => {
    const info = courseInfo.get(key) || { code: '', name: 'Course' };
    return {
      courseKey: key, courseCode: info.code, courseName: info.name,
      attendance: b.held ? percent(b.present, b.held) : null, held: b.held,
      assignmentAvg: avg(b.assignment), quizAvg: avg(b.quiz), codingAvg: avg(b.coding),
      internal: b.marks ? computeInternal(b.marks, { held: b.held, present: b.present }) : null, overall: avg([...b.assignment, ...b.quiz, ...b.coding]),
    };
  }).sort((a, b) => (a.courseCode || a.courseName).localeCompare(b.courseCode || b.courseName));
}

export async function getStudentPerformanceAction(auth: Auth): Promise<Result<StudentPerformance>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'student') return { success: false, error: 'Only students can see this page.' };
  const supabase = db();
  const empty: StudentPerformance = { overallAttendance: null, overallScore: null, gradedItems: 0, trend: 'stable', attendanceTrend: [], marksTrend: [], subjects: [] };
  if (!supabase) return { success: true, data: empty };

  const { data, courseInfo } = await collect(supabase, [v.id]);
  const d = data.get(v.id);
  if (!d) return { success: true, data: empty };
  const ordered = [...d.scores].sort((a, b) => (a.at || '').localeCompare(b.at || '')).map(s => s.pct);
  const recent = avg(ordered.slice(-3)) ?? 0, earlier = avg(ordered.slice(0, -3)) ?? recent;
  return {
    success: true,
    data: {
      overallAttendance: overallAttendance(d)?.shown ?? null,
      overallScore: overallScore(d),
      gradedItems: d.scores.length,
      trend: ordered.length < 4 ? 'stable' : recent - earlier >= 5 ? 'improving' : earlier - recent >= 5 ? 'declining' : 'stable',
      attendanceTrend: monthly(d.attendance, a => a.at, g => percent(g.filter(x => x.present).length, g.length)),
      marksTrend: monthly(d.scores, s => s.at, g => avg(g.map(x => x.pct)) ?? 0),
      subjects: subjectRows(d, courseInfo),
    },
  };
}

// ------------------------------------------------------------
// HOD: class analytics
// ------------------------------------------------------------

export interface ClassStudentRow { id: string; name: string; rollNumber: string; academicYear: number; section: string; attendance: number | null; score: number | null; flagged: string | null }
export interface ClassPerformance {
  students: number;
  averageAttendance: number | null;
  averageScore: number | null;
  honors: number;
  atRisk: ClassStudentRow[];
  subjects: { courseKey: string; label: string; courseName: string; averageScore: number | null; attendance: number | null }[];
  table: ClassStudentRow[];
  sections: Record<number, string[]>;
}

export async function getClassPerformanceAction(auth: Auth, filter: { academicYear: number | 'all'; section: string | 'all' }): Promise<Result<ClassPerformance>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'hod' && v.role !== 'admin') return { success: false, error: 'Only HODs can see class analytics.' };
  const supabase = db();
  const empty: ClassPerformance = { students: 0, averageAttendance: null, averageScore: null, honors: 0, atRisk: [], subjects: [], table: [], sections: {} };
  if (!supabase) return { success: true, data: empty };

  let q = supabase.from('profiles').select('id, full_name, roll_number, academic_year, section').eq('role', 'student');
  if (v.departmentId) q = q.eq('department_id', v.departmentId);
  const all = await rows<any>(q);
  const sections: Record<number, string[]> = {};
  for (const s of all) if (s.academic_year && s.section) sections[s.academic_year] = [...new Set([...(sections[s.academic_year] || []), String(s.section).toUpperCase()])].sort();
  const students = all.filter(s => (filter.academicYear === 'all' || s.academic_year === filter.academicYear)
    && (filter.section === 'all' || String(s.section || '').toUpperCase() === filter.section.toUpperCase()));

  const { data, courseInfo } = await collect(supabase, students.map(s => s.id));
  const table: ClassStudentRow[] = students.map(s => {
    const d = data.get(s.id);
    const att = overallAttendance(d), score = overallScore(d);
    const attendance = att ? att.shown : null;
    const flags = [att && att.exact < AT_RISK_ATTENDANCE ? `${att.shown.toFixed(2)}% attendance` : '', score !== null && score < 65 ? `${score}% score` : ''].filter(Boolean);
    return { id: s.id, name: s.full_name || 'Student', rollNumber: s.roll_number || '', academicYear: s.academic_year || 0, section: s.section || '', attendance, score, flagged: flags.join(' • ') || null };
  }).sort((a, b) => (a.rollNumber || a.name).localeCompare(b.rollNumber || b.name, undefined, { numeric: true }));

  // Per-course averages across the selected students
  const perCourse = new Map<string, { scores: number[]; held: number; present: number }>();
  for (const d of data.values()) for (const [key, b] of d.courses) {
    const c = perCourse.get(key) || { scores: [], held: 0, present: 0 };
    c.scores.push(...b.assignment, ...b.quiz, ...b.coding); c.held += b.held; c.present += b.present;
    perCourse.set(key, c);
  }
  const allHeld = [...data.values()].flatMap(d => [...d.courses.values()]);
  const held = allHeld.reduce((a, b) => a + b.held, 0);

  const scored = table.filter(t => t.score !== null);
  return {
    success: true,
    data: {
      students: table.length,
      averageAttendance: held ? percent(allHeld.reduce((a, b) => a + b.present, 0), held) : null,
      averageScore: avg(scored.map(t => t.score!)),
      honors: scored.filter(t => t.score! >= 85).length,
      atRisk: table.filter(t => t.flagged).sort((a, b) => (a.attendance ?? 100) - (b.attendance ?? 100)),
      subjects: [...perCourse.entries()].map(([key, c]) => {
        const info = courseInfo.get(key) || { code: '', name: 'Course' };
        return { courseKey: key, label: info.code || info.name, courseName: info.name, averageScore: avg(c.scores), attendance: c.held ? percent(c.present, c.held) : null };
      }).sort((a, b) => a.label.localeCompare(b.label)),
      table,
      sections,
    },
  };
}

// ------------------------------------------------------------
// Faculty: internal marks
// ------------------------------------------------------------

export interface MarksRow extends MarkEntry {
  studentId: string; name: string; rollNumber: string;
  /** Classes held and attended in this course, for the attendance marks. */
  held: number; present: number;
  updatedAt: string | null;
}

async function canMark(supabase: any, v: Viewer, courseId: string, academicYear: number, section: string): Promise<boolean> {
  if (v.role === 'hod') return true;
  if (v.role !== 'faculty') return false;
  const slots = await rows<any>(supabase.from('timetable_slots').select('id').eq('faculty_id', v.id).eq('course_id', courseId).eq('academic_year', academicYear).ilike('section', section).limit(1));
  if (slots.length) return true;
  const allocs = await rows<any>(supabase.from('course_allocations').select('id, section').eq('faculty_id', v.id).eq('course_id', courseId));
  return allocs.some((a: any) => !a.section || String(a.section).toUpperCase() === section.toUpperCase());
}

export async function getMarksheetAction(auth: Auth, cls: { courseId: string; academicYear: number; section: string }): Promise<Result<{ rows: MarksRow[]; tableMissing: boolean }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const supabase = db();
  if (!supabase) return { success: true, data: { rows: [], tableMissing: false } };
  if (!cls.courseId) return { success: false, error: 'This class has no course set, so marks cannot be entered for it.' };
  if (!(await canMark(supabase, v, cls.courseId, cls.academicYear, cls.section))) return { success: false, error: 'You do not teach this class.' };

  let q = supabase.from('profiles').select('id, full_name, roll_number').eq('role', 'student').eq('academic_year', cls.academicYear).ilike('section', cls.section);
  if (v.departmentId) q = q.eq('department_id', v.departmentId);
  const students = (await rows<any>(q)).sort((a, b) => (a.roll_number || a.full_name || '').localeCompare(b.roll_number || b.full_name || '', undefined, { numeric: true }));

  const { data: saved, error } = await supabase.from('internal_marks').select(`student_id, ${MARKS_COLUMNS}, updated_at`).eq('course_id', cls.courseId);
  const tableMissing = isMarksSchemaError(error);
  const attendance = await classAttendance(supabase, cls.courseId, students.map(s => s.id));

  return {
    success: true,
    data: {
      tableMissing,
      rows: students.map(s => {
        const m = (saved || []).find((x: any) => x.student_id === s.id);
        const a = attendance.get(s.id) || { held: 0, present: 0 };
        return {
          studentId: s.id, name: s.full_name || 'Student', rollNumber: s.roll_number || '',
          ...toEntry(m), held: a.held, present: a.present,
          updatedAt: m?.updated_at ?? null,
        };
      }),
    },
  };
}

export async function saveMarksheetAction(
  auth: Auth,
  cls: { courseId: string; courseCode: string; courseName: string; academicYear: number; section: string },
  marks: ({ studentId: string } & MarkEntry)[],
): Promise<Result<{ saved: number }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const supabase = db();
  if (!supabase) return { success: false, error: 'Marks need the database to be configured.' };
  if (!(await canMark(supabase, v, cls.courseId, cls.academicYear, cls.section))) return { success: false, error: 'You do not teach this class.' };

  for (const m of marks) {
    const err = validateEntry(m);
    if (err) return { success: false, error: err };
  }

  let q = supabase.from('profiles').select('id, full_name, roll_number').eq('role', 'student').eq('academic_year', cls.academicYear).ilike('section', cls.section);
  if (v.departmentId) q = q.eq('department_id', v.departmentId);
  const roster = new Map((await rows<any>(q)).map(s => [s.id, s]));

  const now = new Date().toISOString();
  const payload = marks.filter(m => roster.has(m.studentId)).map(m => ({
    course_id: cls.courseId, course_code: cls.courseCode || null, course_name: cls.courseName || null, department_id: v.departmentId || null,
    academic_year: cls.academicYear, section: cls.section.toUpperCase(), student_id: m.studentId,
    student_name: roster.get(m.studentId).full_name || null, roll_number: roster.get(m.studentId).roll_number || null,
    ...Object.fromEntries(ENTRY_FIELDS.map(f => [f, m[f] ?? null])), updated_by: v.id, updated_by_name: v.name, updated_at: now,
  }));
  if (!payload.length) return { success: true, data: { saved: 0 } };
  const { error } = await supabase.from('internal_marks').upsert(payload, { onConflict: 'course_id,student_id' });
  if (error) return { success: false, error: isMarksSchemaError(error) ? MARKS_MIGRATION : error.message };
  return { success: true, data: { saved: payload.length } };
}

/** Classes held and attended per student in one course (for the attendance marks). */
async function classAttendance(supabase: any, courseId: string, studentIds: string[]): Promise<Map<string, { held: number; present: number }>> {
  const out = new Map<string, { held: number; present: number }>();
  if (!studentIds.length) return out;
  const sessions = await rows<any>(supabase.from('attendance_sessions').select('id').eq('course_id', courseId));
  if (!sessions.length) return out;
  const ids = new Set(studentIds);
  const records = await inChunks<any>(sessions.map(s => s.id), c => supabase.from('attendance_records').select('student_id, status').in('session_id', c));
  for (const r of records) {
    if (!ids.has(r.student_id)) continue;
    const a = out.get(r.student_id) || { held: 0, present: 0 };
    a.held++; if (r.status === 'present') a.present++;
    out.set(r.student_id, a);
  }
  return out;
}
