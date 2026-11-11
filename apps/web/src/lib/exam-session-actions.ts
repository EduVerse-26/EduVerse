'use server';

/**
 * Exam mode (proctoring) session actions. The violation count lives on the server so a page
 * refresh can't reset it. After MAX_WARNINGS warnings, the next violation terminates the exam.
 */

import { getViewer, isStaff } from './server-viewer';
import type { Auth } from './assessments-actions';
import {
  COUNTED, MAX_WARNINGS, mockSessions, rowToSession, loadSession, sessionDb, markSessionFinished, isSessionCompleted,
  type ExamKind, type ExamSession, type ViolationType,
} from './exam-session-store';

const ALREADY_COMPLETED = 'You have already completed this exam. Ask your faculty if you need another attempt.';

/** Student: mark their exam finished so it can't be started again (unless faculty grants a re-attempt). */
export async function finishExamSessionAction(auth: Auth, kind: ExamKind, examId: string): Promise<{ success: boolean }> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || v.role !== 'student') return { success: false };
  await markSessionFinished(kind, examId, v.id);
  return { success: true };
}

/** Student: completion status of their exam sessions for a kind, keyed by exam id. */
export async function getMyExamStatusAction(auth: Auth, kind: ExamKind): Promise<Record<string, { completed: boolean; terminated: boolean; violations: number }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return {};
  const supabase = sessionDb();
  const list: ExamSession[] = supabase
    ? ((await supabase.from('exam_sessions').select('*').eq('kind', kind).eq('student_id', v.id)).data || []).map(rowToSession)
    : mockSessions.filter(s => s.kind === kind && s.studentId === v.id);
  return Object.fromEntries(list.map(s => [s.examId, { completed: isSessionCompleted(s), terminated: s.terminated, violations: s.violations }]));
}


type Result<T> = { success: true; data: T } | { success: false; error: string };

const MIGRATION_HINT = 'Exam mode table missing. Run packages/api/src/migrations/create_exam_sessions.sql in the Supabase SQL editor.';
const schemaErr = (e: any) => ['42P01', 'PGRST205'].includes(e?.code) || /does not exist|could not find the table/i.test(e?.message || '');

/** Student: start (or resume) their exam session. */
export async function startExamSessionAction(auth: Auth, kind: ExamKind, examId: string): Promise<Result<ExamSession>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || v.role !== 'student') return { success: false, error: 'Only students can start an exam' };

  const existing = await loadSession(kind, examId, v.id);
  if (existing?.finishedAt) return { success: false, error: ALREADY_COMPLETED };
  if (existing) return { success: true, data: existing };

  const supabase = sessionDb();
  if (supabase) {
    const { data, error } = await supabase
      .from('exam_sessions')
      .insert({ kind, exam_id: examId, student_id: v.id, student_name: v.name })
      .select().single();
    if (error) {
      if (error.code === '23505') { // started in another tab at the same moment
        const again = await loadSession(kind, examId, v.id);
        if (again) return { success: true, data: again };
      }
      return { success: false, error: schemaErr(error) ? MIGRATION_HINT : error.message };
    }
    return { success: true, data: rowToSession(data) };
  }
  const s: ExamSession = {
    kind, examId, studentId: v.id, studentName: v.name, violations: 0, maxWarnings: MAX_WARNINGS,
    terminated: false, events: [], startedAt: new Date().toISOString(),
  };
  mockSessions.push(s);
  return { success: true, data: s };
}

/** Student: record a violation and get the updated session. */
export async function recordViolationAction(auth: Auth, kind: ExamKind, examId: string, type: ViolationType): Promise<Result<ExamSession>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v || v.role !== 'student') return { success: false, error: 'Not allowed' };

  const s = await loadSession(kind, examId, v.id);
  if (!s) return { success: false, error: 'Exam session not started' };
  if (s.terminated) return { success: true, data: s };

  const violations = s.violations + (COUNTED.includes(type) ? 1 : 0);
  const terminated = violations > MAX_WARNINGS;
  const events = [...s.events, { type, at: new Date().toISOString() }].slice(-100);
  const terminatedAt = terminated ? new Date().toISOString() : undefined;

  const supabase = sessionDb();
  if (supabase) {
    const { data, error } = await supabase
      .from('exam_sessions')
      .update({ violations, events, terminated, terminated_at: terminatedAt || null })
      .eq('kind', kind).eq('exam_id', examId).eq('student_id', v.id)
      .select().single();
    if (error) return { success: false, error: schemaErr(error) ? MIGRATION_HINT : error.message };
    return { success: true, data: rowToSession(data) };
  }
  Object.assign(s, { violations, events, terminated, terminatedAt });
  return { success: true, data: s };
}

/** Staff: exam-mode sessions (warnings, termination) for an exam. */
export async function getExamSessionsAction(auth: Auth, kind: ExamKind, examId: string): Promise<ExamSession[]> {
  const v = await getViewer(auth.token, auth.local);
  if (!isStaff(v)) return [];
  const supabase = sessionDb();
  if (supabase) {
    const { data } = await supabase.from('exam_sessions').select('*').eq('kind', kind).eq('exam_id', examId);
    return (data || []).map(rowToSession);
  }
  return mockSessions.filter(s => s.kind === kind && s.examId === examId);
}
