/**
 * Exam-session storage shared by server actions (not a server action module itself).
 * Import only from server code.
 */
import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';

export type ExamKind = 'quiz' | 'coding';
export type ViolationType = 'fullscreen_exit' | 'tab_switch' | 'window_blur' | 'paste_blocked' | 'copy_blocked' | 'devtools';

/** Number of warnings a student gets; the next counted violation ends the exam. */
export const MAX_WARNINGS = 3;

/** Violations that count toward termination (blocked clipboard attempts are logged only). */
export const COUNTED: ViolationType[] = ['fullscreen_exit', 'tab_switch', 'window_blur', 'devtools'];

export interface ExamSession {
  kind: ExamKind;
  examId: string;
  studentId: string;
  studentName: string;
  violations: number;
  maxWarnings: number;
  terminated: boolean;
  terminatedAt?: string;
  events: { type: ViolationType; at: string }[];
  startedAt: string;
  /** Set when the student finished (submitted / ended) the exam. */
  finishedAt?: string;
}

/** Finished normally, or ended for violations. */
export const isSessionCompleted = (s: ExamSession | null) => !!s && (!!s.finishedAt || s.terminated);

export const mockSessions: ExamSession[] = [];

export function sessionDb() { return isSupabaseConfigured() ? createAdminClient() : null; }

export function rowToSession(r: any): ExamSession {
  return {
    kind: r.kind, examId: r.exam_id, studentId: r.student_id, studentName: r.student_name || 'Student',
    violations: r.violations ?? 0, maxWarnings: MAX_WARNINGS, terminated: !!r.terminated,
    terminatedAt: r.terminated_at || undefined, events: r.events || [], startedAt: r.started_at,
    finishedAt: r.finished_at || undefined,
  };
}

/** Marks the student's session finished (no-op if there is no session). */
export async function markSessionFinished(kind: ExamKind, examId: string, studentId: string) {
  const supabase = sessionDb();
  const at = new Date().toISOString();
  if (supabase) {
    const { error } = await supabase.from('exam_sessions').update({ finished_at: at })
      .eq('kind', kind).eq('exam_id', examId).eq('student_id', studentId).is('finished_at', null);
    if (error) console.error('[exam-session] Could not record finish. Has add_exam_session_finished.sql been run?', error.message);
    return;
  }
  const s = mockSessions.find(x => x.kind === kind && x.examId === examId && x.studentId === studentId);
  if (s && !s.finishedAt) s.finishedAt = at;
}

export async function loadSession(kind: ExamKind, examId: string, studentId: string): Promise<ExamSession | null> {
  const supabase = sessionDb();
  if (!supabase) return mockSessions.find(s => s.kind === kind && s.examId === examId && s.studentId === studentId) || null;
  const { data } = await supabase.from('exam_sessions').select('*')
    .eq('kind', kind).eq('exam_id', examId).eq('student_id', studentId).maybeSingle();
  return data ? rowToSession(data) : null;
}

/** Clears a student's exam-mode session (warnings / termination). Returns what was cleared. */
export async function resetSession(kind: ExamKind, examId: string, studentId: string): Promise<ExamSession | null> {
  const prev = await loadSession(kind, examId, studentId);
  if (!prev) return null;
  const supabase = sessionDb();
  if (supabase) {
    await supabase.from('exam_sessions').delete().eq('kind', kind).eq('exam_id', examId).eq('student_id', studentId);
  } else {
    const i = mockSessions.findIndex(s => s.kind === kind && s.examId === examId && s.studentId === studentId);
    if (i !== -1) mockSessions.splice(i, 1);
  }
  return prev;
}

/** A terminated session may still submit within a 2-minute grace window (for the auto-submit). */
export async function isSessionLocked(kind: ExamKind, examId: string, studentId: string): Promise<boolean> {
  const s = await loadSession(kind, examId, studentId);
  if (!s?.terminated || !s.terminatedAt) return false;
  return Date.now() - new Date(s.terminatedAt).getTime() > 2 * 60_000;
}
