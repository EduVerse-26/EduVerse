'use server';

/**
 * Dashboard summaries for each role, computed on the server from the real tables
 * (profiles, departments, courses, attendance, assignments, quizzes, coding exams).
 * Nothing here is sample data: when a table is empty the numbers are simply zero.
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { getViewer, visibleToStudent, type Viewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { campusNow, percent } from './attendance-rules';

type Result<T> = { success: true; data: T } | { success: false; error: string };
const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }

/** Runs a query and returns its rows, or [] if the table is missing or the query fails. */
async function rows<T = any>(q: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  try { const { data, error } = await q; return error ? [] : data || []; } catch { return []; }
}


// ------------------------------------------------------------
// Shared: attendance and scores per student
// ------------------------------------------------------------

interface StudentStat { id: string; name: string; rollNumber: string; academicYear: number; section: string; held: number; present: number; attendance: number; scoreItems: number; score: number }

async function attendanceByStudent(supabase: any, sessionFilter: (q: any) => any) {
  const sessions = await rows<any>(sessionFilter(supabase.from('attendance_sessions').select('id, course_id, course_code, course_name, date').not('posted_at', 'is', null)));
  const ids = sessions.map(s => s.id);
  const records: any[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    records.push(...await rows<any>(supabase.from('attendance_records').select('session_id, student_id, status').in('session_id', ids.slice(i, i + 200))));
  }
  return { sessions, records };
}

/** Average % across graded assignments, submitted quizzes and coding exams, per student. */
async function scoresByStudent(supabase: any, studentIds: string[]): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (!studentIds.length) return out;
  const add = (id: string, pct: number) => { if (Number.isFinite(pct)) { const a = out.get(id) || []; a.push(Math.max(0, Math.min(100, pct))); out.set(id, a); } };

  for (let i = 0; i < studentIds.length; i += 200) {
    const chunk = studentIds.slice(i, i + 200);
    const [subs, attempts, code] = await Promise.all([
      rows<any>(supabase.from('assignment_submissions').select('student_id, marks, assignment_id').in('student_id', chunk).not('marks', 'is', null)),
      rows<any>(supabase.from('quiz_attempts').select('student_id, percentage, score, total_points').in('student_id', chunk).not('submitted_at', 'is', null)),
      rows<any>(supabase.from('code_submissions').select('student_id, exam_id, problem_id, score, max_score, submitted_at').in('student_id', chunk)),
    ]);
    if (subs.length) {
      const maxById = new Map((await rows<any>(supabase.from('assignments').select('id, max_marks').in('id', [...new Set(subs.map(s => s.assignment_id))]))).map(a => [a.id, a.max_marks || 100]));
      for (const s of subs) add(s.student_id, (s.marks / (maxById.get(s.assignment_id) || 100)) * 100);
    }
    for (const a of attempts) add(a.student_id, a.percentage ?? (a.total_points ? (a.score / a.total_points) * 100 : NaN));
    // Coding: best score per problem, summed per exam
    const best = new Map<string, { score: number; max: number }>();
    for (const c of code) {
      const k = `${c.student_id}|${c.exam_id}|${c.problem_id}`;
      const prev = best.get(k);
      if (!prev || c.score > prev.score) best.set(k, { score: c.score || 0, max: c.max_score || 0 });
    }
    const perExam = new Map<string, { score: number; max: number }>();
    for (const [k, v] of best) {
      const [sid, exam] = k.split('|');
      const e = perExam.get(`${sid}|${exam}`) || { score: 0, max: 0 };
      e.score += v.score; e.max += v.max; perExam.set(`${sid}|${exam}`, e);
    }
    for (const [k, v] of perExam) if (v.max > 0) add(k.split('|')[0], (v.score / v.max) * 100);
  }
  return out;
}

const avg = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);

// ------------------------------------------------------------
// Admin
// ------------------------------------------------------------

export interface AdminDashboard {
  totals: { departments: number; users: number; admins: number; hods: number; faculty: number; students: number; inactive: number };
  departments: { id: string; name: string; code: string; hodName: string | null; faculty: number; students: number }[];
  recentUsers: { id: string; name: string; email: string; role: string; departmentName: string | null; createdAt: string }[];
}

export async function getAdminDashboardAction(auth: Auth): Promise<Result<AdminDashboard>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'admin') return { success: false, error: 'Only admins can see this dashboard.' };
  const supabase = db();
  if (!supabase) return { success: true, data: { totals: { departments: 0, users: 0, admins: 0, hods: 0, faculty: 0, students: 0, inactive: 0 }, departments: [], recentUsers: [] } };

  const [depts, profiles] = await Promise.all([
    rows<any>(supabase.from('departments').select('id, name, code, hod_id').order('name')),
    rows<any>(supabase.from('profiles').select('id, full_name, email, role, department_id, status, created_at')),
  ]);
  const name = (id: string | null) => profiles.find(p => p.id === id)?.full_name || null;
  const count = (role: string) => profiles.filter(p => p.role === role).length;

  return {
    success: true,
    data: {
      totals: {
        departments: depts.length, users: profiles.length, admins: count('admin'), hods: count('hod'),
        faculty: count('faculty'), students: count('student'), inactive: profiles.filter(p => p.status && p.status !== 'active').length,
      },
      departments: depts.map(d => ({
        id: d.id, name: d.name, code: d.code || String(d.name || '').slice(0, 3).toUpperCase(),
        hodName: name(d.hod_id) || profiles.find(p => p.role === 'hod' && p.department_id === d.id)?.full_name || null,
        faculty: profiles.filter(p => p.role === 'faculty' && p.department_id === d.id).length,
        students: profiles.filter(p => p.role === 'student' && p.department_id === d.id).length,
      })),
      recentUsers: [...profiles].filter(p => p.role !== 'admin')
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, 6)
        .map(p => ({ id: p.id, name: p.full_name || 'User', email: p.email || '', role: p.role, departmentName: depts.find(d => d.id === p.department_id)?.name || null, createdAt: p.created_at })),
    },
  };
}

// ------------------------------------------------------------
// HOD
// ------------------------------------------------------------

export interface HodDashboard {
  department: { name: string; code: string };
  counts: { faculty: number; students: number; courses: number; allocatedCourses: number };
  studentsByYear: Record<number, number>;
  attendance: { average: number; sessions: number; todayClasses: number; todayPosted: number };
  top: StudentStat[];
  atRisk: (StudentStat & { reason: string })[];
}

export async function getHodDashboardAction(auth: Auth): Promise<Result<HodDashboard>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'hod') return { success: false, error: 'Only HODs can see this dashboard.' };
  const supabase = db();
  const empty: HodDashboard = { department: { name: 'Department', code: '' }, counts: { faculty: 0, students: 0, courses: 0, allocatedCourses: 0 }, studentsByYear: {}, attendance: { average: 0, sessions: 0, todayClasses: 0, todayPosted: 0 }, top: [], atRisk: [] };
  if (!supabase || !v.departmentId) return { success: true, data: empty };
  const dept = v.departmentId;
  const now = campusNow();

  const [deptRow, people, courses, todaySlots, todaySessions] = await Promise.all([
    rows<any>(supabase.from('departments').select('name, code').eq('id', dept).limit(1)),
    rows<any>(supabase.from('profiles').select('id, full_name, role, academic_year, section, roll_number').eq('department_id', dept).in('role', ['faculty', 'student'])),
    rows<any>(supabase.from('courses').select('id, semester').eq('department_id', dept)),
    rows<any>(supabase.from('timetable_slots').select('id, type').eq('department_id', dept).eq('day', now.weekday)),
    rows<any>(supabase.from('attendance_sessions').select('slot_id, posted_at').eq('department_id', dept).eq('date', now.date)),
  ]);
  const courseIds = courses.map(c => c.id);
  const allocs = courseIds.length ? await rows<any>(supabase.from('course_allocations').select('course_id').in('course_id', courseIds)) : [];
  const students = people.filter(p => p.role === 'student');

  const { sessions, records } = await attendanceByStudent(supabase, q => q.eq('department_id', dept));
  const scores = await scoresByStudent(supabase, students.map(s => s.id));

  const stats: StudentStat[] = students.map(s => {
    const mine = records.filter(r => r.student_id === s.id);
    const present = mine.filter(r => r.status === 'present').length;
    const sc = scores.get(s.id) || [];
    return {
      id: s.id, name: s.full_name || 'Student', rollNumber: s.roll_number || '', academicYear: s.academic_year || 0, section: s.section || '',
      held: mine.length, present, attendance: percent(present, mine.length), scoreItems: sc.length, score: avg(sc),
    };
  });

  const teaching = todaySlots.filter(s => s.type !== 'break' && s.type !== 'free');
  const studentsByYear: Record<number, number> = {};
  for (const s of students) if (s.academic_year) studentsByYear[s.academic_year] = (studentsByYear[s.academic_year] || 0) + 1;

  const atRisk = stats
    .map(s => {
      const reasons = [
        s.held > 0 && s.attendance < 75 ? `${s.attendance}% attendance` : '',
        s.scoreItems > 0 && s.score < 40 ? `${s.score}% average score` : '',
      ].filter(Boolean);
      return { ...s, reason: reasons.join(' • ') };
    })
    .filter(s => s.reason)
    .sort((a, b) => (a.held ? a.attendance : 100) - (b.held ? b.attendance : 100) || a.score - b.score)
    .slice(0, 6);

  return {
    success: true,
    data: {
      department: { name: deptRow[0]?.name || 'Department', code: deptRow[0]?.code || '' },
      counts: { faculty: people.length - students.length, students: students.length, courses: courses.length, allocatedCourses: new Set(allocs.map(a => a.course_id)).size },
      studentsByYear,
      attendance: {
        average: percent(records.filter(r => r.status === 'present').length, records.length),
        sessions: sessions.length,
        todayClasses: teaching.length,
        todayPosted: todaySessions.filter(s => s.posted_at && teaching.some(t => t.id === s.slot_id)).length,
      },
      top: stats.filter(s => s.scoreItems > 0).sort((a, b) => b.score - a.score || b.attendance - a.attendance).slice(0, 5),
      atRisk,
    },
  };
}

// ------------------------------------------------------------
// Student
// ------------------------------------------------------------

export interface StudentDashboard {
  profile: { name: string; academicYear: number | null; section: string | null; rollNumber: string | null; departmentName: string | null };
  attendance: {
    overall: number; held: number; present: number;
    courses: { key: string; courseCode: string; courseName: string; held: number; present: number; percentage: number }[];
    /** Every class marked for this student, newest first. */
    history: { date: string; startTime: string; courseCode: string; courseName: string; present: boolean; postedBy: string | null }[];
  };
  score: { average: number; items: number; trend: 'up' | 'down' | 'stable' };
  upcomingTests: number;
}

export async function getStudentDashboardAction(auth: Auth): Promise<Result<StudentDashboard>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'student') return { success: false, error: 'Only students can see this dashboard.' };
  const supabase = db();
  const profile = { name: v.name, academicYear: v.academicYear ?? null, section: v.section ?? null, rollNumber: v.rollNumber ?? null, departmentName: null as string | null };
  if (!supabase) return { success: true, data: { profile, attendance: { overall: 0, held: 0, present: 0, courses: [], history: [] }, score: { average: 0, items: 0, trend: 'stable' }, upcomingTests: 0 } };

  if (v.departmentId) profile.departmentName = (await rows<any>(supabase.from('departments').select('name').eq('id', v.departmentId).limit(1)))[0]?.name || null;

  // Attendance per course, from the records faculty posted for this student
  const myRecords = await rows<any>(supabase.from('attendance_records').select('session_id, status').eq('student_id', v.id));
  const sessionIds = [...new Set(myRecords.map(r => r.session_id))];
  const sessions: any[] = [];
  for (let i = 0; i < sessionIds.length; i += 200) {
    sessions.push(...await rows<any>(supabase.from('attendance_sessions').select('id, course_id, course_code, course_name, date, start_time, posted_by_name').in('id', sessionIds.slice(i, i + 200))));
  }
  const history = myRecords
    .map(r => ({ r, s: sessions.find(x => x.id === r.session_id) }))
    .filter(({ s }) => s)
    .map(({ r, s }) => ({ date: s.date, startTime: s.start_time, courseCode: s.course_code || '', courseName: s.course_name || 'Course not set', present: r.status === 'present', postedBy: s.posted_by_name || null }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime));
  const byCourse = new Map<string, { key: string; courseCode: string; courseName: string; held: number; present: number; percentage: number }>();
  for (const r of myRecords) {
    const s = sessions.find(x => x.id === r.session_id);
    const key = s?.course_id || s?.course_code || 'none';
    const c = byCourse.get(key) || { key, courseCode: s?.course_code || '', courseName: s?.course_name || 'Course not set', held: 0, present: 0, percentage: 0 };
    c.held++; if (r.status === 'present') c.present++;
    byCourse.set(key, c);
  }
  const courses = [...byCourse.values()].map(c => ({ ...c, percentage: percent(c.present, c.held) })).sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  const present = myRecords.filter(r => r.status === 'present').length;

  // Scores, oldest to newest, for the average and the trend
  const timeline: { at: string; pct: number }[] = [];
  const [subs, attempts] = await Promise.all([
    rows<any>(supabase.from('assignment_submissions').select('marks, assignment_id, evaluated_at, submitted_at').eq('student_id', v.id).not('marks', 'is', null)),
    rows<any>(supabase.from('quiz_attempts').select('percentage, score, total_points, submitted_at').eq('student_id', v.id).not('submitted_at', 'is', null)),
  ]);
  if (subs.length) {
    const maxById = new Map((await rows<any>(supabase.from('assignments').select('id, max_marks').in('id', subs.map(s => s.assignment_id)))).map(a => [a.id, a.max_marks || 100]));
    for (const s of subs) timeline.push({ at: s.evaluated_at || s.submitted_at || '', pct: (s.marks / (maxById.get(s.assignment_id) || 100)) * 100 });
  }
  for (const a of attempts) { const pct = a.percentage ?? (a.total_points ? (a.score / a.total_points) * 100 : NaN); if (Number.isFinite(pct)) timeline.push({ at: a.submitted_at, pct }); }
  // Average over everything graded (assignments, quizzes, coding); trend over dated assignment/quiz results
  const allPcts = (await scoresByStudent(supabase, [v.id])).get(v.id) || [];
  const ordered = timeline.sort((a, b) => a.at.localeCompare(b.at)).map(t => t.pct);
  const recent = avg(ordered.slice(-3)), earlier = avg(ordered.slice(0, -3));
  const trend: 'up' | 'down' | 'stable' = ordered.length < 4 ? 'stable' : recent - earlier >= 5 ? 'up' : earlier - recent >= 5 ? 'down' : 'stable';

  // Tests still to take: published, visible to me, not ended, not yet attempted
  const nowIso = new Date().toISOString();
  const [quizzes, exams, myAttempts, myCode] = await Promise.all([
    rows<any>(supabase.from('quizzes').select('id, end_time, academic_year, sections, department_id').eq('is_published', true)),
    rows<any>(supabase.from('coding_exams').select('id, end_time, academic_year, sections, department_id').eq('is_published', true)),
    rows<any>(supabase.from('quiz_attempts').select('quiz_id').eq('student_id', v.id).not('submitted_at', 'is', null)),
    rows<any>(supabase.from('code_submissions').select('exam_id').eq('student_id', v.id)),
  ]);
  const visible = (r: any) => visibleToStudent({ academicYear: r.academic_year || undefined, sections: r.sections || [], departmentId: r.department_id || undefined }, v as Viewer) && (!r.end_time || r.end_time > nowIso);
  const doneQuiz = new Set(myAttempts.map(a => a.quiz_id)), doneExam = new Set(myCode.map(c => c.exam_id));
  const upcomingTests = quizzes.filter(q => visible(q) && !doneQuiz.has(q.id)).length + exams.filter(e => visible(e) && !doneExam.has(e.id)).length;

  return {
    success: true,
    data: {
      profile,
      attendance: { overall: percent(present, myRecords.length), held: myRecords.length, present, courses, history },
      score: { average: avg(allPcts), items: allPcts.length, trend },
      upcomingTests,
    },
  };
}
