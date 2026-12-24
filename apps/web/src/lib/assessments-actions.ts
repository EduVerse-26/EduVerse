'use server';

/**
 * Server actions for Quizzes and Coding Exams.
 *
 * Every action takes `auth` (the user's access token). The server identifies the user and:
 *  - students only see PUBLISHED items targeted at their own year / section / department,
 *    and never receive correct answers or hidden test cases;
 *  - faculty see and edit only their own items (HOD/admin: their department's).
 *
 * Uses Supabase tables (create_assessments_tables.sql + add_assessment_audience_and_assignments.sql)
 * when configured, otherwise shared in-memory mock data for local development.
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockQuizzes, mockCodingExams, mockFaculty, mockCourseAllocations, mockCourses } from '@eduverse/api/src/mock-data';
import type {
  Quiz, QuizQuestion, QuizAttempt, CodingExam, CodingProblem, CodeSubmission,
  ProgrammingLanguage, TestCaseResult, Verdict,
} from '@eduverse/types';
import { getViewer, isStaff, visibleToStudent, normalizeSections, type Viewer, type LocalUserHint } from './server-viewer';
import { loadSession, isSessionLocked, resetSession, markSessionFinished, type ExamKind, type ExamSession } from './exam-session-store';
import { runProgram, gradeProgram, activeEngine, RUNNER_NOT_CONFIGURED } from './code-runner';
import { notifyTargetStudents, notifyUsers, removeNotifications } from './notification-store';

/** Published: tell the targeted students (once each). Unpublished: withdraw the notification. */
async function syncQuizNotification(q: Quiz) {
  if (!q.isPublished) return removeNotifications(`quiz:${q.id}`);
  await notifyTargetStudents(q, { key: `quiz:${q.id}`, title: 'New quiz available', message: `${q.title} • ${q.courseCode}`, category: 'quiz', link: `/student/quizzes/${q.id}` });
}
async function syncExamNotification(e: CodingExam) {
  if (!e.isPublished) return removeNotifications(`coding:${e.id}`);
  await notifyTargetStudents(e, { key: `coding:${e.id}`, title: 'New coding exam', message: `${e.title} • ${e.courseCode}`, category: 'coding_exam', link: `/student/coding-exams/${e.id}` });
}
import {
  loadActiveGrant, markGrantUsed, getTargetRoster, mockGrants, grantDb, rowToGrant,
  type ExamGrant, type RosterStudent,
} from './exam-grant-store';

/** Latest unrevoked, unused grant that expired within `graceMs` (covers auto-submit at the deadline). */
async function loadRecentGrant(kind: ExamKind, examId: string, studentId: string, graceMs: number): Promise<ExamGrant | null> {
  const since = Date.now() - graceMs;
  const supabase = grantDb();
  if (!supabase) {
    return mockGrants.find(g => g.kind === kind && g.examId === examId && g.studentId === studentId && !g.usedAt && !g.revokedAt
      && new Date(g.availableUntil).getTime() > since) || null;
  }
  const { data } = await supabase.from('exam_grants').select('*')
    .eq('kind', kind).eq('exam_id', examId).eq('student_id', studentId)
    .is('used_at', null).is('revoked_at', null).gt('available_until', new Date(since).toISOString())
    .order('created_at', { ascending: false }).limit(1);
  return data?.[0] ? rowToGrant(data[0]) : null;
}

const EXAM_MODE_REQUIRED = 'Start the exam in exam mode (fullscreen) before submitting.';
const EXAM_LOCKED = 'Your exam was ended because you left exam mode too many times.';
const EXAM_FINISHED = 'You have already finished this exam.';
const isFinished = async (kind: ExamKind, examId: string, studentId: string) => !!(await loadSession(kind, examId, studentId))?.finishedAt;

type Result<T> = { success: true; data: T } | { success: false; error: string };
export interface Auth { token: string; local?: LocalUserHint }

const MIGRATION_HINT =
  'Assessment tables are missing or outdated in Supabase. Run create_assessments_tables.sql and add_assessment_audience_and_assignments.sql (packages/api/src/migrations) in the Supabase SQL editor.';
const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';

const mockQuizAttempts: QuizAttempt[] = [];
const mockCodeSubmissions: CodeSubmission[] = [];
const mockQuizAttemptHistory: (QuizAttempt & { archivedAt: string; reason?: string })[] = [];

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }

function isSchemaError(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  return ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(error.code || '') ||
    /does not exist|could not find the (table|.*column)/i.test(error.message || '');
}
const dbError = (e: { code?: string; message?: string }) => (isSchemaError(e) ? MIGRATION_HINT : e.message || 'Database error');

function newId(prefix: string) { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }

/** Mock faculty records use `fac-x` ids while signed-in users have `usr-fac-x` ids. */
function idsFor(userId: string) {
  const ids = new Set<string>([userId]);
  const f = mockFaculty.find(m => m.userId === userId || m.id === userId);
  if (f) { ids.add(f.id); ids.add(f.userId); }
  return ids;
}

/** Owner, or HOD/admin of the same department, may manage an item. */
function canManage(v: Viewer, item: { facultyId: string; departmentId?: string }) {
  if (!isStaff(v)) return false;
  if (idsFor(v.id).has(item.facultyId)) return true;
  if (v.role === 'admin') return true;
  return v.role === 'hod' && (!item.departmentId || item.departmentId === v.departmentId);
}

/** Staff lists show only what that person created (an HOD in the Faculty view too); admins see everything. */
function staffScope<T extends { facultyId: string; departmentId?: string }>(v: Viewer, list: T[]) {
  if (v.role === 'admin') return list;
  const ids = idsFor(v.id);
  return list.filter(i => ids.has(i.facultyId));
}

function isOpenNow(start?: string, end?: string, graceMs = 0) {
  const now = Date.now();
  if (start && now < new Date(start).getTime()) return false;
  if (end && now > new Date(end).getTime() + graceMs) return false;
  return true;
}

const sumQuizPoints = (qs: QuizQuestion[]) => qs.reduce((a, q) => a + (Number(q.points) || 0), 0);
const problemPoints = (p: CodingProblem) => [...p.sampleTestCases, ...p.hiddenTestCases].reduce((a, t) => a + (Number(t.points) || 0), 0) || p.maxPoints;
const audienceRow = (x: { academicYear?: number; sections?: string[]; departmentId?: string }) => ({
  academic_year: x.academicYear || null,
  sections: normalizeSections(x.sections),
  department_id: x.departmentId || null,
});
const audienceFromRow = (r: any) => ({
  academicYear: r.academic_year ?? undefined,
  sections: Array.isArray(r.sections) ? r.sections : [],
  departmentId: r.department_id || undefined,
});

// ============================================================
// Row mappers
// ============================================================

function rowToQuiz(r: any, attemptsCount = 0): Quiz {
  return {
    id: r.id, title: r.title,
    courseId: r.course_id || '', courseName: r.course_name || '', courseCode: r.course_code || '',
    facultyId: r.faculty_id || '', facultyName: r.faculty_name || '',
    duration: r.duration ?? 30, startTime: r.start_time || '', endTime: r.end_time || '',
    questions: r.questions || [], totalPoints: r.total_points ?? 0,
    batch: r.batch || '', section: r.section || '',
    isPublished: !!r.is_published, attemptsCount,
    ...audienceFromRow(r),
  };
}

function quizToRow(q: Quiz) {
  return {
    title: q.title, course_id: q.courseId, course_name: q.courseName, course_code: q.courseCode,
    faculty_id: q.facultyId, faculty_name: q.facultyName, duration: q.duration,
    start_time: q.startTime || null, end_time: q.endTime || null,
    questions: q.questions, total_points: q.totalPoints,
    batch: q.batch, section: q.section, is_published: q.isPublished,
    ...audienceRow(q), updated_at: new Date().toISOString(),
  };
}

function rowToAttempt(r: any): QuizAttempt {
  return {
    id: r.id, quizId: r.quiz_id, studentId: r.student_id, studentName: r.student_name || 'Student',
    answers: r.answers || {}, startedAt: r.started_at, submittedAt: r.submitted_at || undefined,
    score: r.score ?? undefined, totalPoints: r.total_points ?? 0, percentage: r.percentage ?? undefined,
  };
}

function rowToExam(r: any): CodingExam {
  return {
    id: r.id, title: r.title,
    courseId: r.course_id || '', courseName: r.course_name || '', courseCode: r.course_code || '',
    facultyId: r.faculty_id || '', facultyName: r.faculty_name || '',
    duration: r.duration ?? 120, startTime: r.start_time || '', endTime: r.end_time || '',
    problems: r.problems || [], totalPoints: r.total_points ?? 0,
    batch: r.batch || '', section: r.section || '', isPublished: !!r.is_published,
    allowedLanguages: r.allowed_languages || ['python', 'java', 'cpp'],
    ...audienceFromRow(r),
  };
}

function examToRow(e: CodingExam) {
  return {
    title: e.title, course_id: e.courseId, course_name: e.courseName, course_code: e.courseCode,
    faculty_id: e.facultyId, faculty_name: e.facultyName, duration: e.duration,
    start_time: e.startTime || null, end_time: e.endTime || null,
    problems: e.problems, total_points: e.totalPoints, batch: e.batch, section: e.section,
    allowed_languages: e.allowedLanguages, is_published: e.isPublished,
    ...audienceRow(e), updated_at: new Date().toISOString(),
  };
}

function rowToSubmission(r: any): CodeSubmission {
  return {
    id: r.id, examId: r.exam_id, problemId: r.problem_id, studentId: r.student_id,
    studentName: r.student_name || 'Student', language: r.language, code: r.code,
    submittedAt: r.submitted_at, verdict: r.verdict, score: r.score ?? 0, maxScore: r.max_score ?? 0,
    executionTime: r.execution_time ?? undefined, memoryUsed: r.memory_used ?? undefined,
    testCaseResults: r.test_case_results || [],
  };
}

/** Removes everything a student must not see before the quiz is graded. */
function sanitizeQuiz(q: Quiz): Quiz {
  return { ...q, questions: q.questions.map(({ correctAnswer: _c, explanation: _e, ...rest }) => ({ ...rest, correctAnswer: '' })) };
}

/** Removes hidden test case contents. */
function sanitizeExam(e: CodingExam): CodingExam {
  return {
    ...e,
    problems: e.problems.map(p => ({
      ...p,
      hiddenTestCases: p.hiddenTestCases.map(t => ({ ...t, input: '', expectedOutput: '' })),
    })),
  };
}

// ============================================================
// Faculty teaching options
// ============================================================

export interface TeachingOption {
  courseId: string;
  courseName: string;
  courseCode: string;
  semester?: number;
  /** True if the HOD allocated this course to the signed-in faculty member. */
  allocated: boolean;
  /** Sections this faculty member is allocated to for the course. */
  allocatedSections: string[];
}

/**
 * Courses a faculty member can create assessments for: every course in their department
 * (so the year picker always has options), with their own allocations marked.
 */
export async function getFacultyTeachingOptionsAction(auth: Auth): Promise<TeachingOption[]> {
  const v = await getViewer(auth.token, auth.local);
  if (!isStaff(v)) return [];

  type C = { id: string; name: string; code: string; semester?: number | null };
  let courses: C[] = [];
  let allocs: { courseId: string; section: string }[] = [];

  const supabase = db();
  if (supabase) {
    let cq = supabase.from('courses').select('id, name, code, semester');
    if (v!.departmentId) cq = cq.eq('department_id', v!.departmentId);
    const [{ data: cs }, { data: as }] = await Promise.all([
      cq,
      supabase.from('course_allocations').select('course_id, section').eq('faculty_id', v!.id),
    ]);
    courses = cs || [];
    allocs = (as || []).map((a: any) => ({ courseId: a.course_id, section: String(a.section || '').toUpperCase() }));
    // Allocated courses from another department still belong in the list
    const missing = allocs.map(a => a.courseId).filter(id => !courses.some(c => c.id === id));
    if (missing.length) {
      const { data: extra } = await supabase.from('courses').select('id, name, code, semester').in('id', missing);
      courses = [...courses, ...(extra || [])];
    }
  } else {
    const ids = idsFor(v!.id);
    courses = mockCourses.filter(c => !v!.departmentId || c.departmentId === v!.departmentId);
    allocs = mockCourseAllocations.filter(a => ids.has(a.facultyId)).map(a => ({ courseId: a.courseId, section: a.section.toUpperCase() }));
  }

  return courses
    .map(c => {
      const mine = allocs.filter(a => a.courseId === c.id);
      return {
        courseId: c.id, courseName: c.name, courseCode: c.code,
        semester: c.semester ? Number(c.semester) : undefined,
        allocated: mine.length > 0,
        allocatedSections: [...new Set(mine.map(a => a.section).filter(Boolean))].sort(),
      };
    })
    .sort((a, b) => Number(b.allocated) - Number(a.allocated) || (a.semester || 99) - (b.semester || 99) || a.courseCode.localeCompare(b.courseCode));
}

// ============================================================
// Quizzes
// ============================================================

async function loadAllQuizzes(withCounts = true): Promise<Quiz[] | { error: string }> {
  const supabase = db();
  if (!supabase) {
    return mockQuizzes.map(q => ({ ...q, attemptsCount: mockQuizAttempts.filter(a => a.quizId === q.id).length || q.attemptsCount || 0 }));
  }
  const { data, error } = await supabase.from('quizzes').select('*').order('created_at', { ascending: false });
  if (error || !data) return { error: dbError(error!) };
  const counts = new Map<string, number>();
  if (withCounts && data.length) {
    const { data: attempts } = await supabase.from('quiz_attempts').select('quiz_id').in('quiz_id', data.map((r: any) => r.id));
    attempts?.forEach((a: any) => counts.set(a.quiz_id, (counts.get(a.quiz_id) || 0) + 1));
  }
  return data.map((r: any) => rowToQuiz(r, counts.get(r.id) || 0));
}

async function loadQuiz(id: string): Promise<Quiz | null> {
  const supabase = db();
  if (!supabase) return mockQuizzes.find(q => q.id === id) || null;
  const { data } = await supabase.from('quizzes').select('*').eq('id', id).maybeSingle();
  return data ? rowToQuiz(data) : null;
}

/** Faculty / HOD: only the quizzes they created. Student: published quizzes for their year & section (answers removed). */
export async function listQuizzesAction(auth: Auth): Promise<Result<Quiz[]>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const all = await loadAllQuizzes(v.role !== 'student'); // attempt counts are only shown to staff
  if ('error' in all) return { success: false, error: all.error };
  if (v.role === 'student') {
    return { success: true, data: all.filter(q => q.isPublished && visibleToStudent(q, v)).map(sanitizeQuiz) };
  }
  return { success: true, data: staffScope(v, all) };
}

export interface StudentQuizView {
  quiz: Quiz;            // sanitized (no answers) until attempted
  attempt?: QuizAttempt; // present once the student has submitted
  status: 'upcoming' | 'open' | 'closed';
  /** Faculty-granted personal attempt window (re-attempt or late attempt). */
  grant?: { availableUntil: string; createdAt: string; reason?: string };
}

/** Student: a quiz to take (no answers), or their graded attempt with answers if already submitted. */
export async function getQuizForStudentAction(auth: Auth, quizId: string): Promise<Result<StudentQuizView>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const quiz = await loadQuiz(quizId);
  if (!quiz || !quiz.isPublished || (v.role === 'student' && !visibleToStudent(quiz, v))) {
    return { success: false, error: 'Quiz not found' };
  }
  const attempt = await findAttempt(quiz.id, v.id);
  const g = attempt ? null : await loadActiveGrant('quiz', quiz.id, v.id);
  const now = Date.now();
  const status = g ? 'open'
    : quiz.startTime && now < new Date(quiz.startTime).getTime() ? 'upcoming'
    : quiz.endTime && now > new Date(quiz.endTime).getTime() ? 'closed' : 'open';
  const grant = g ? { availableUntil: g.availableUntil, createdAt: g.createdAt, reason: g.reason } : undefined;
  // Answers are revealed only after the student has submitted
  return { success: true, data: { quiz: attempt ? quiz : sanitizeQuiz(quiz), attempt: attempt || undefined, status, grant } };
}

async function findAttempt(quizId: string, studentId: string): Promise<QuizAttempt | null> {
  const supabase = db();
  if (!supabase) return mockQuizAttempts.find(a => a.quizId === quizId && a.studentId === studentId) || null;
  const { data } = await supabase.from('quiz_attempts').select('*').eq('quiz_id', quizId).eq('student_id', studentId).maybeSingle();
  return data ? rowToAttempt(data) : null;
}

/** Student: their attempts, keyed by quiz id (for the quiz list). */
export async function getMyQuizAttemptsAction(auth: Auth): Promise<Record<string, QuizAttempt>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return {};
  const supabase = db();
  const list: QuizAttempt[] = supabase
    ? ((await supabase.from('quiz_attempts').select('*').eq('student_id', v.id)).data || []).map(rowToAttempt)
    : mockQuizAttempts.filter(a => a.studentId === v.id);
  return Object.fromEntries(list.map(a => [a.quizId, a]));
}

export async function saveQuizAction(auth: Auth, input: Quiz): Promise<Result<Quiz>> {
  const v = await getViewer(auth.token, auth.local);
  if (!isStaff(v)) return { success: false, error: NOT_SIGNED_IN };
  if (!input.title.trim()) return { success: false, error: 'Quiz title is required' };
  if (!input.courseId) return { success: false, error: 'Select a course' };
  if (!input.academicYear) return { success: false, error: 'Select the year this quiz is for' };

  let existing: Quiz | null = null;
  if (input.id) {
    existing = await loadQuiz(input.id);
    if (!existing) return { success: false, error: 'Quiz not found' };
    if (!canManage(v!, existing)) return { success: false, error: 'You can only edit your own quizzes' };
  }

  const quiz: Quiz = {
    ...input,
    title: input.title.trim(),
    sections: normalizeSections(input.sections),
    facultyId: existing?.facultyId || v!.id,
    facultyName: existing?.facultyName || v!.name,
    departmentId: existing?.departmentId || v!.departmentId,
    totalPoints: sumQuizPoints(input.questions),
  };

  const supabase = db();
  if (supabase) {
    const row = quizToRow(quiz);
    const { data, error } = input.id
      ? await supabase.from('quizzes').update(row).eq('id', input.id).select().single()
      : await supabase.from('quizzes').insert(row).select().single();
    if (error) return { success: false, error: dbError(error) };
    const savedQuiz = rowToQuiz(data, input.attemptsCount);
    await syncQuizNotification(savedQuiz);
    return { success: true, data: savedQuiz };
  }
  if (input.id) {
    const idx = mockQuizzes.findIndex(q => q.id === input.id);
    mockQuizzes[idx] = quiz;
    await syncQuizNotification(quiz);
    return { success: true, data: quiz };
  }
  const created = { ...quiz, id: newId('quiz'), attemptsCount: 0 };
  mockQuizzes.unshift(created);
  await syncQuizNotification(created);
  return { success: true, data: created };
}

export async function setQuizPublishedAction(auth: Auth, id: string, isPublished: boolean): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  const quiz = await loadQuiz(id);
  if (!v || !quiz || !canManage(v, quiz)) return { success: false, error: 'Quiz not found' };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('quizzes').update({ is_published: isPublished, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { success: false, error: dbError(error) };
  } else {
    mockQuizzes.find(m => m.id === id)!.isPublished = isPublished;
  }
  await syncQuizNotification({ ...quiz, isPublished });
  return { success: true, data: null };
}

export async function deleteQuizAction(auth: Auth, id: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  const quiz = await loadQuiz(id);
  if (!v || !quiz || !canManage(v, quiz)) return { success: false, error: 'Quiz not found' };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('quizzes').delete().eq('id', id);
    if (error) return { success: false, error: dbError(error) };
  } else {
    mockQuizzes.splice(mockQuizzes.findIndex(m => m.id === id), 1);
    for (let i = mockQuizAttempts.length - 1; i >= 0; i--) if (mockQuizAttempts[i].quizId === id) mockQuizAttempts.splice(i, 1);
  }
  await removeNotifications(`quiz:${id}`);
  return { success: true, data: null };
}

/** Faculty: all attempts for one of their quizzes. */
export async function getQuizAttemptsAction(auth: Auth, quizId: string): Promise<QuizAttempt[]> {
  const v = await getViewer(auth.token, auth.local);
  const quiz = await loadQuiz(quizId);
  if (!v || !quiz || !canManage(v, quiz)) return [];
  const supabase = db();
  if (supabase) {
    const { data } = await supabase.from('quiz_attempts').select('*').eq('quiz_id', quizId).order('submitted_at', { ascending: false });
    return (data || []).map(rowToAttempt);
  }
  return mockQuizAttempts.filter(a => a.quizId === quizId);
}

/** Grace after a quiz's own time limit, for the browser's auto-submit to arrive. */
const QUIZ_GRACE_MS = 2 * 60_000;
/** Grace after a coding exam's own time limit. */
const CODING_GRACE_MS = 60_000;

/**
 * When a student's own time runs out: their exam session's start as recorded by the server
 * (never a time sent by the browser), or the opening time if they started early, plus the
 * duration. A faculty-granted re-attempt deletes the old session, so it starts a fresh timer.
 */
function timeUpError(session: ExamSession | null, exam: { duration?: number; startTime?: string }, graceMs: number, what: string): string | null {
  const minutes = Number(exam.duration) || 0;
  if (!session?.startedAt || minutes <= 0) return null;
  const started = Date.parse(session.startedAt);
  if (!Number.isFinite(started)) return null;
  const opens = exam.startTime ? Date.parse(exam.startTime) : NaN;
  const from = Number.isFinite(opens) ? Math.max(started, opens) : started;
  return Date.now() > from + minutes * 60_000 + graceMs ? `Your time for this ${what} is over.` : null;
}

/** Student: grades and stores their (single) attempt. Returns the attempt; reload the quiz to see answers. */
export async function submitQuizAttemptAction(auth: Auth, input: {
  quizId: string;
  answers: Record<string, string>;
  /** Ignored: the server's exam session start is used. Kept so older pages still work. */
  startedAt?: string;
}): Promise<Result<QuizAttempt>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'student') return { success: false, error: 'Only students can attempt quizzes' };
  const quiz = await loadQuiz(input.quizId);
  if (!quiz || !quiz.isPublished || !visibleToStudent(quiz, v)) return { success: false, error: 'Quiz not found' };
  const grant = await loadActiveGrant('quiz', quiz.id, v.id)
    // a grant that expired moments ago still covers the final auto-submit
    || await loadRecentGrant('quiz', quiz.id, v.id, 2 * 60_000);
  if (!grant) {
    if (!isOpenNow(quiz.startTime, undefined)) return { success: false, error: 'This quiz has not opened yet' };
    if (!isOpenNow(undefined, quiz.endTime, 2 * 60_000)) return { success: false, error: 'This quiz has closed' };
  }
  if (await findAttempt(quiz.id, v.id)) return { success: false, error: 'You have already submitted this quiz' };
  const session = await loadSession('quiz', quiz.id, v.id);
  if (!session) return { success: false, error: EXAM_MODE_REQUIRED };
  if (await isSessionLocked('quiz', quiz.id, v.id)) return { success: false, error: EXAM_LOCKED };
  const timeUp = timeUpError(session, quiz, QUIZ_GRACE_MS, 'quiz');
  if (timeUp) return { success: false, error: timeUp };

  const score = quiz.questions.reduce((acc, q) => {
    const given = (input.answers[q.id] || '').trim().toLowerCase();
    return acc + (given && given === q.correctAnswer.trim().toLowerCase() ? q.points : 0);
  }, 0);
  const totalPoints = quiz.totalPoints || sumQuizPoints(quiz.questions);
  const attempt: QuizAttempt = {
    id: newId('attempt'), quizId: quiz.id, studentId: v.id, studentName: v.name,
    answers: input.answers, startedAt: session.startedAt || new Date().toISOString(),
    submittedAt: new Date().toISOString(), score, totalPoints,
    percentage: totalPoints ? Math.round((score / totalPoints) * 100) : 0,
  };

  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('quiz_attempts').insert({
      quiz_id: attempt.quizId, student_id: attempt.studentId, student_name: attempt.studentName,
      answers: attempt.answers, score: attempt.score, total_points: attempt.totalPoints,
      percentage: attempt.percentage, started_at: attempt.startedAt, submitted_at: attempt.submittedAt,
    }).select().single();
    if (error) {
      if (error.code === '23505') return { success: false, error: 'You have already submitted this quiz' };
      return { success: false, error: dbError(error) };
    }
    if (grant) await markGrantUsed(grant.id);
    await markSessionFinished('quiz', quiz.id, v.id);
    return { success: true, data: rowToAttempt(data) };
  }
  mockQuizAttempts.push(attempt);
  if (grant) await markGrantUsed(grant.id);
  await markSessionFinished('quiz', quiz.id, v.id);
  return { success: true, data: attempt };
}

// ============================================================
// Coding Exams
// ============================================================

async function loadAllExams(): Promise<CodingExam[] | { error: string }> {
  const supabase = db();
  if (!supabase) return [...mockCodingExams];
  const { data, error } = await supabase.from('coding_exams').select('*').order('created_at', { ascending: false });
  if (error || !data) return { error: dbError(error!) };
  return data.map(rowToExam);
}

async function loadExam(id: string): Promise<CodingExam | null> {
  const supabase = db();
  if (!supabase) return mockCodingExams.find(e => e.id === id) || null;
  const { data } = await supabase.from('coding_exams').select('*').eq('id', id).maybeSingle();
  return data ? rowToExam(data) : null;
}

export async function listCodingExamsAction(auth: Auth): Promise<Result<CodingExam[]>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const all = await loadAllExams();
  if ('error' in all) return { success: false, error: all.error };
  if (v.role === 'student') {
    return { success: true, data: all.filter(e => e.isPublished && visibleToStudent(e, v)).map(sanitizeExam) };
  }
  return { success: true, data: staffScope(v, all) };
}

/** Student: exam to attempt (hidden test cases removed). Staff who manage it get the full exam. */
export async function getCodingExamAction(auth: Auth, id: string): Promise<CodingExam | null> {
  const v = await getViewer(auth.token, auth.local);
  const exam = await loadExam(id);
  if (!v || !exam) return null;
  if (canManage(v, exam)) return exam;
  if (!exam.isPublished || (v.role === 'student' && !visibleToStudent(exam, v))) return null;
  return sanitizeExam(exam);
}

export async function saveCodingExamAction(auth: Auth, input: CodingExam): Promise<Result<CodingExam>> {
  const v = await getViewer(auth.token, auth.local);
  if (!isStaff(v)) return { success: false, error: NOT_SIGNED_IN };
  if (!input.title.trim()) return { success: false, error: 'Exam title is required' };
  if (!input.courseId) return { success: false, error: 'Select a course' };
  if (!input.academicYear) return { success: false, error: 'Select the year this exam is for' };
  if (!input.allowedLanguages.length) return { success: false, error: 'Allow at least one language' };

  let existing: CodingExam | null = null;
  if (input.id) {
    existing = await loadExam(input.id);
    if (!existing) return { success: false, error: 'Exam not found' };
    if (!canManage(v!, existing)) return { success: false, error: 'You can only edit your own exams' };
  }

  const exam: CodingExam = {
    ...input,
    title: input.title.trim(),
    sections: normalizeSections(input.sections),
    facultyId: existing?.facultyId || v!.id,
    facultyName: existing?.facultyName || v!.name,
    departmentId: existing?.departmentId || v!.departmentId,
    problems: input.problems.map(p => ({ ...p, maxPoints: problemPoints(p) })),
  };
  exam.totalPoints = exam.problems.reduce((a, p) => a + p.maxPoints, 0);

  const supabase = db();
  if (supabase) {
    const row = examToRow(exam);
    const { data, error } = input.id
      ? await supabase.from('coding_exams').update(row).eq('id', input.id).select().single()
      : await supabase.from('coding_exams').insert(row).select().single();
    if (error) return { success: false, error: dbError(error) };
    const saved = rowToExam(data);
    if (saved.problems.some(p => p.examId !== saved.id)) {
      saved.problems = saved.problems.map(p => ({ ...p, examId: saved.id }));
      await supabase.from('coding_exams').update({ problems: saved.problems }).eq('id', saved.id);
    }
    await syncExamNotification(saved);
    return { success: true, data: saved };
  }
  if (input.id) {
    mockCodingExams[mockCodingExams.findIndex(e => e.id === input.id)] = exam;
    await syncExamNotification(exam);
    return { success: true, data: exam };
  }
  const id = newId('code-exam');
  const created = { ...exam, id, problems: exam.problems.map(p => ({ ...p, examId: id })) };
  mockCodingExams.unshift(created);
  await syncExamNotification(created);
  return { success: true, data: created };
}

export async function setCodingExamPublishedAction(auth: Auth, id: string, isPublished: boolean): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  const exam = await loadExam(id);
  if (!v || !exam || !canManage(v, exam)) return { success: false, error: 'Exam not found' };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('coding_exams').update({ is_published: isPublished, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { success: false, error: dbError(error) };
  } else {
    mockCodingExams.find(m => m.id === id)!.isPublished = isPublished;
  }
  await syncExamNotification({ ...exam, isPublished });
  return { success: true, data: null };
}

export async function deleteCodingExamAction(auth: Auth, id: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  const exam = await loadExam(id);
  if (!v || !exam || !canManage(v, exam)) return { success: false, error: 'Exam not found' };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('coding_exams').delete().eq('id', id);
    if (error) return { success: false, error: dbError(error) };
  } else {
    mockCodingExams.splice(mockCodingExams.findIndex(m => m.id === id), 1);
    for (let i = mockCodeSubmissions.length - 1; i >= 0; i--) if (mockCodeSubmissions[i].examId === id) mockCodeSubmissions.splice(i, 1);
  }
  await removeNotifications(`coding:${id}`);
  return { success: true, data: null };
}

/** Faculty: all submissions for one of their exams. */
export async function getCodeSubmissionsAction(auth: Auth, examId: string): Promise<CodeSubmission[]> {
  const v = await getViewer(auth.token, auth.local);
  const exam = await loadExam(examId);
  if (!v || !exam || !canManage(v, exam)) return [];
  const supabase = db();
  if (supabase) {
    const { data } = await supabase.from('code_submissions').select('*').eq('exam_id', examId).order('submitted_at', { ascending: false });
    return (data || []).map(rowToSubmission);
  }
  return mockCodeSubmissions.filter(s => s.examId === examId).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
}

/** Student: their own submissions for an exam (best score per problem shown in the UI). */
export async function getMyCodeSubmissionsAction(auth: Auth, examId?: string): Promise<CodeSubmission[]> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return [];
  const supabase = db();
  let list: CodeSubmission[];
  if (supabase) {
    let q = supabase.from('code_submissions').select('*').eq('student_id', v.id);
    if (examId) q = q.eq('exam_id', examId);
    list = ((await q.order('submitted_at', { ascending: false })).data || []).map(rowToSubmission);
  } else {
    list = mockCodeSubmissions.filter(s => s.studentId === v.id && (!examId || s.examId === examId));
  }
  // Never expose hidden test case data back to the student
  return list.map(s => ({ ...s, testCaseResults: s.testCaseResults.map(t => (t.isHidden ? { ...t, actualOutput: undefined, expectedOutput: undefined } : t)) }));
}

/** Simple per-user throttle so Run/Submit can't flood the code runner. */
const lastRunAt = new Map<string, number>();
function throttled(userId: string, ms = 2000) {
  const now = Date.now();
  if (now - (lastRunAt.get(userId) || 0) < ms) return true;
  lastRunAt.set(userId, now);
  return false;
}

export interface RunCaseResult {
  label: string;
  input: string;
  expectedOutput?: string;
  actualOutput: string;
  stderr: string;
  verdict: Verdict | 'ran';
  passed?: boolean;
  timeMs: number;
}

/**
 * Student (or the exam's faculty): really executes the code against the problem's SAMPLE test cases,
 * or against custom input when provided. Nothing is stored.
 */
export async function runCodeAction(auth: Auth, input: {
  examId: string;
  problemId: string;
  language: ProgrammingLanguage;
  code: string;
  customInput?: string;
}): Promise<Result<{ compileError?: string; cases: RunCaseResult[] }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const exam = await loadExam(input.examId);
  const problem = exam?.problems.find(p => p.id === input.problemId);
  if (!exam || !problem) return { success: false, error: 'Problem not found' };
  if (v.role === 'student') {
    if (!exam.isPublished || !visibleToStudent(exam, v)) return { success: false, error: 'Problem not found' };
    const session = await loadSession('coding', exam.id, v.id);
    if (!session) return { success: false, error: EXAM_MODE_REQUIRED };
    if (await isSessionLocked('coding', exam.id, v.id)) return { success: false, error: EXAM_LOCKED };
    if (await isFinished('coding', exam.id, v.id)) return { success: false, error: EXAM_FINISHED };
    const timeUp = timeUpError(session, exam, CODING_GRACE_MS, 'exam');
    if (timeUp) return { success: false, error: timeUp };
  } else if (!canManage(v, exam)) {
    return { success: false, error: 'Problem not found' };
  }
  if (!exam.allowedLanguages.includes(input.language)) return { success: false, error: `${input.language} is not allowed for this exam` };
  if (!input.code.trim()) return { success: false, error: 'Write some code first' };
  if (!activeEngine()) return { success: false, error: RUNNER_NOT_CONFIGURED };
  if (throttled(v.id)) return { success: false, error: 'Please wait a moment before running again.' };

  const limits = { language: input.language, code: input.code, timeLimitSec: problem.timeLimit || 2, memoryMb: problem.memoryLimit || 256 };

  if (input.customInput !== undefined) {
    const r = await runProgram({ ...limits, stdin: input.customInput });
    if (r.status === 'internal_error') return { success: false, error: r.message || 'Code runner error' };
    if (r.status === 'compile_error') return { success: true, data: { compileError: r.message || r.stderr, cases: [] } };
    return {
      success: true,
      data: {
        cases: [{
          label: 'Custom input', input: input.customInput, actualOutput: r.stdout, stderr: r.stderr, timeMs: r.timeMs,
          verdict: r.status === 'timeout' ? 'time_limit_exceeded' : r.status === 'runtime_error' ? 'runtime_error' : 'ran',
        }],
      },
    };
  }

  const graded = await gradeProgram(limits, problem.sampleTestCases);
  if (graded.internalError) return { success: false, error: graded.internalError };
  if (graded.compileError) return { success: true, data: { compileError: graded.compileError, cases: [] } };
  return {
    success: true,
    data: {
      cases: graded.results.map((r, i) => ({
        label: `Sample ${i + 1}`, input: r.input || '', expectedOutput: r.expectedOutput, actualOutput: r.actualOutput || '',
        stderr: r.stderr || '', verdict: r.verdict, passed: r.passed, timeMs: Math.round((r.executionTime || 0) * 1000),
      })),
    },
  };
}

/**
 * Student: runs the code against ALL test cases (sample + hidden), scores it, and stores the submission.
 * Uses the configured code runner (see lib/code-runner.ts).
 */
export async function submitCodeAction(auth: Auth, input: {
  examId: string;
  problemId: string;
  language: ProgrammingLanguage;
  code: string;
}): Promise<Result<CodeSubmission>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'student') return { success: false, error: 'Only students can submit solutions' };
  const exam = await loadExam(input.examId);
  const problem = exam?.problems.find(p => p.id === input.problemId);
  if (!exam || !problem || !exam.isPublished || !visibleToStudent(exam, v)) return { success: false, error: 'Problem not found' };
  const grant = await loadActiveGrant('coding', exam.id, v.id) || await loadRecentGrant('coding', exam.id, v.id, 60_000);
  if (!grant) {
    if (!isOpenNow(exam.startTime, undefined)) return { success: false, error: 'This exam has not started yet' };
    if (!isOpenNow(undefined, exam.endTime, 60_000)) return { success: false, error: 'The exam has ended' };
  }
  if (!exam.allowedLanguages.includes(input.language)) return { success: false, error: `${input.language} is not allowed for this exam` };
  const session = await loadSession('coding', exam.id, v.id);
  if (!session) return { success: false, error: EXAM_MODE_REQUIRED };
  if (await isSessionLocked('coding', exam.id, v.id)) return { success: false, error: EXAM_LOCKED };
  if (await isFinished('coding', exam.id, v.id)) return { success: false, error: EXAM_FINISHED };
  const timeUp = timeUpError(session, exam, CODING_GRACE_MS, 'exam');
  if (timeUp) return { success: false, error: timeUp };

  if (!input.code.trim()) return { success: false, error: 'Write some code first' };
  if (!activeEngine()) return { success: false, error: RUNNER_NOT_CONFIGURED };
  if (throttled(`submit:${v.id}`, 3000)) return { success: false, error: 'Please wait a moment before submitting again.' };

  const allCases = [...problem.sampleTestCases, ...problem.hiddenTestCases];
  const graded = await gradeProgram(
    { language: input.language, code: input.code, timeLimitSec: problem.timeLimit || 2, memoryMb: problem.memoryLimit || 256 },
    allCases,
  );
  if (graded.internalError) return { success: false, error: graded.internalError };

  let score = 0;
  const testCaseResults: TestCaseResult[] = graded.results.map(({ stderr: _s, input: _i, ...r }) => {
    if (r.passed) score += Number(allCases.find(c => c.id === r.testCaseId)?.points) || 0;
    return r;
  });
  // Overall verdict: accepted only if all pass; otherwise the first failing verdict
  const firstFail = testCaseResults.find(r => !r.passed);
  const maxScore = problemPoints(problem);
  const sub: CodeSubmission = {
    id: newId('sub'), examId: exam.id, problemId: problem.id, studentId: v.id, studentName: v.name,
    language: input.language, code: input.code, submittedAt: new Date().toISOString(),
    verdict: firstFail ? firstFail.verdict : 'accepted',
    score: Math.min(score, maxScore), maxScore,
    executionTime: Math.max(0, ...testCaseResults.map(r => r.executionTime || 0)),
    testCaseResults,
  };

  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('code_submissions').insert({
      exam_id: sub.examId, problem_id: sub.problemId, student_id: sub.studentId, student_name: sub.studentName,
      language: sub.language, code: sub.code, verdict: sub.verdict, score: sub.score, max_score: sub.maxScore,
      execution_time: sub.executionTime, memory_used: sub.memoryUsed, test_case_results: sub.testCaseResults,
    }).select().single();
    if (error) return { success: false, error: dbError(error) };
    return { success: true, data: rowToSubmission(data) };
  }
  mockCodeSubmissions.push(sub);
  return { success: true, data: sub };
}

// ============================================================
// Re-attempts / late attempts (granted by faculty)
// ============================================================

export interface GrantInfo {
  id: string;
  studentId: string;
  studentName?: string;
  grantedByName?: string;
  reason?: string;
  availableUntil: string;
  createdAt: string;
  status: 'active' | 'used' | 'expired' | 'revoked';
}

const grantStatus = (g: ExamGrant): GrantInfo['status'] =>
  g.revokedAt ? 'revoked' : g.usedAt ? 'used' : new Date(g.availableUntil).getTime() < Date.now() ? 'expired' : 'active';

async function loadManagedItem(v: Viewer, kind: ExamKind, examId: string) {
  const item = kind === 'quiz' ? await loadQuiz(examId) : await loadExam(examId);
  return item && canManage(v, item) ? item : null;
}

/**
 * Faculty: allow one student to attempt again (or late). Archives their previous quiz attempt,
 * clears their exam-mode warnings, and opens a personal window of `hours` hours.
 */
export async function grantReattemptAction(auth: Auth, input: {
  kind: ExamKind;
  examId: string;
  studentId: string;
  studentName?: string;
  hours: number;
  reason?: string;
}): Promise<Result<GrantInfo>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !isStaff(v)) return { success: false, error: NOT_SIGNED_IN };
  const item = await loadManagedItem(v, input.kind, input.examId);
  if (!item) return { success: false, error: 'Not found' };
  const hours = Math.min(Math.max(Number(input.hours) || 24, 0.25), 24 * 14);
  const availableUntil = new Date(Date.now() + hours * 3600_000).toISOString();
  const reason = input.reason?.trim() || undefined;

  // Previous exam-mode session (warnings / termination) is cleared so they start fresh
  const prevSession = await resetSession(input.kind, input.examId, input.studentId);

  const supabase = grantDb();
  if (input.kind === 'quiz') {
    const prev = await findAttempt(input.examId, input.studentId);
    if (prev) {
      if (supabase) {
        const { error: hErr } = await supabase.from('quiz_attempt_history').insert({
          id: prev.id, quiz_id: prev.quizId, student_id: prev.studentId, student_name: prev.studentName,
          answers: prev.answers, score: prev.score ?? null, total_points: prev.totalPoints, percentage: prev.percentage ?? null,
          started_at: prev.startedAt, submitted_at: prev.submittedAt ?? null,
          violations: prevSession?.violations ?? null, terminated: prevSession?.terminated ?? null,
          archived_by: v.id, reason: reason || null,
        });
        if (hErr) return { success: false, error: dbError(hErr) };
        await supabase.from('quiz_attempts').delete().eq('id', prev.id);
      } else {
        mockQuizAttemptHistory.push({ ...prev, archivedAt: new Date().toISOString(), reason });
        mockQuizAttempts.splice(mockQuizAttempts.findIndex(a => a.id === prev.id), 1);
      }
    }
  }

  const notifyGrant = () => notifyUsers([{ id: input.studentId, role: 'student' }], {
    key: `grant:${input.kind}:${input.examId}:${Date.now()}`,
    title: 'Re-attempt allowed',
    message: `${item.title} is open for you until ${new Date(availableUntil).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}`,
    category: 'reattempt',
    link: input.kind === 'quiz' ? `/student/quizzes/${input.examId}` : `/student/coding-exams/${input.examId}`,
  });

  // Revoke any earlier active grant for this student, then create the new one
  const g: ExamGrant = {
    id: newId('grant'), kind: input.kind, examId: input.examId, studentId: input.studentId,
    studentName: input.studentName, grantedBy: v.id, grantedByName: v.name, reason,
    availableUntil, createdAt: new Date().toISOString(),
  };
  if (supabase) {
    await supabase.from('exam_grants').update({ revoked_at: new Date().toISOString() })
      .eq('kind', input.kind).eq('exam_id', input.examId).eq('student_id', input.studentId)
      .is('used_at', null).is('revoked_at', null);
    const { data, error } = await supabase.from('exam_grants').insert({
      kind: g.kind, exam_id: g.examId, student_id: g.studentId, student_name: g.studentName || null,
      granted_by: g.grantedBy, granted_by_name: g.grantedByName, reason: g.reason || null, available_until: g.availableUntil,
    }).select().single();
    if (error) return { success: false, error: dbError(error) };
    const saved = rowToGrant(data);
    await notifyGrant();
    return { success: true, data: { ...saved, status: grantStatus(saved) } };
  }
  mockGrants.filter(x => x.kind === g.kind && x.examId === g.examId && x.studentId === g.studentId && !x.usedAt && !x.revokedAt)
    .forEach(x => { x.revokedAt = new Date().toISOString(); });
  mockGrants.push(g);
  await notifyGrant();
  return { success: true, data: { ...g, status: 'active' } };
}

export async function revokeGrantAction(auth: Auth, kind: ExamKind, examId: string, grantId: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !(await loadManagedItem(v, kind, examId))) return { success: false, error: 'Not found' };
  const supabase = grantDb();
  if (supabase) {
    const { error } = await supabase.from('exam_grants').update({ revoked_at: new Date().toISOString() }).eq('id', grantId).eq('exam_id', examId);
    if (error) return { success: false, error: dbError(error) };
  } else {
    const g = mockGrants.find(x => x.id === grantId);
    if (g) g.revokedAt = new Date().toISOString();
  }
  return { success: true, data: null };
}

/** Faculty: grants issued for an exam, plus the class roster (to find students who never attempted). */
export async function getExamGrantsAndRosterAction(auth: Auth, kind: ExamKind, examId: string): Promise<{ grants: GrantInfo[]; roster: RosterStudent[] }> {
  const v = await getViewer(auth.token, auth.local);
  const item = v ? await loadManagedItem(v, kind, examId) : null;
  if (!item) return { grants: [], roster: [] };
  const supabase = grantDb();
  const raw: ExamGrant[] = supabase
    ? ((await supabase.from('exam_grants').select('*').eq('kind', kind).eq('exam_id', examId).order('created_at', { ascending: false })).data || []).map(rowToGrant)
    : mockGrants.filter(g => g.kind === kind && g.examId === examId);
  return {
    grants: raw.map(g => ({ ...g, status: grantStatus(g) })),
    roster: await getTargetRoster(item),
  };
}

/** Faculty: archived (earlier) quiz attempts. */
export async function getQuizAttemptHistoryAction(auth: Auth, quizId: string): Promise<(QuizAttempt & { archivedAt: string; reason?: string })[]> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || !(await loadManagedItem(v, 'quiz', quizId))) return [];
  const supabase = grantDb();
  if (supabase) {
    const { data } = await supabase.from('quiz_attempt_history').select('*').eq('quiz_id', quizId).order('archived_at', { ascending: false });
    return (data || []).map((r: any) => ({ ...rowToAttempt(r), archivedAt: r.archived_at, reason: r.reason || undefined }));
  }
  return mockQuizAttemptHistory.filter(a => a.quizId === quizId);
}

/** Student: their active grants for a kind, keyed by exam id. */
export async function getMyGrantsAction(auth: Auth, kind: ExamKind): Promise<Record<string, { availableUntil: string; createdAt: string; reason?: string }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return {};
  const now = Date.now();
  const supabase = grantDb();
  const list: ExamGrant[] = supabase
    ? ((await supabase.from('exam_grants').select('*').eq('kind', kind).eq('student_id', v.id)
        .is('used_at', null).is('revoked_at', null).gt('available_until', new Date(now).toISOString())).data || []).map(rowToGrant)
    : mockGrants.filter(g => g.kind === kind && g.studentId === v.id && !g.usedAt && !g.revokedAt && new Date(g.availableUntil).getTime() > now);
  return Object.fromEntries(list.map(g => [g.examId, { availableUntil: g.availableUntil, createdAt: g.createdAt, reason: g.reason }]));
}
