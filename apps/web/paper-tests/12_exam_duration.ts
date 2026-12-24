// Task 5: a quiz or coding exam ends at the server's session start + its duration
// (+2 min grace for quizzes, +1 min for coding), whatever the browser sends.
// In-memory mode only (Supabase variables unset). Run from apps/web.
import * as X from '../src/lib/exam-session-actions'; import * as A from '../src/lib/assessments-actions'; import { mockSessions } from '../src/lib/exam-session-store';
import { writeFileSync } from 'fs';
const RD = Date; let off = 0; class FD extends RD { constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(RD.now() + off); } static now() { return RD.now() + off; } } (globalThis as any).Date = FD;
const log = console.log; console.log = () => {}; console.error = () => {};
const F: any = { token: '', local: { id: 'usr-fac-1', role: 'faculty', departmentId: 'dept-1', name: 'f' } };
const S = (i: string): any => ({ token: '', local: { id: i, role: 'student', departmentId: 'dept-1', name: i } });
const iso = (m: number) => new RD(RD.now() + m * 60e3).toISOString();
const min = (m: number) => { off = m * 60e3; };
const checks: [string, boolean, string?][] = [];
const ok = (n: string, r: any, want: boolean) => checks.push([n, !!r?.success === want, r?.success ? undefined : r?.error]);
process.env.CODE_RUNNER = 'local';

(async () => {
  const quiz = (extra: any = {}) => A.saveQuizAction(F, { title: 'Q', courseId: 'course-1', courseName: '', courseCode: '', duration: 10, startTime: iso(-1), endTime: iso(600), questions: [{ id: 'q1', type: 'mcq', text: '', options: ['a', 'b'], correctAnswer: 'a', points: 1 }], totalPoints: 0, batch: '', section: '', isPublished: true, attemptsCount: 0, academicYear: 2, sections: ['A'], ...extra } as any) as Promise<any>;
  const submit = (st: any, qid: string, startedAt?: string) => A.submitQuizAttemptAction(st, { quizId: qid, answers: { q1: 'a' }, startedAt });

  // Quiz: 10 minutes, 2 minutes grace
  const q: any = await quiz(); const qid = q.data.id;
  const s1 = S('usr-stu-1'), s2 = S('usr-stu-2'), s3 = S('usr-stu-3'), s4 = S('usr-stu-4');
  for (const s of [s1, s2, s3, s4]) { off = 0; await X.startExamSessionAction(s, 'quiz', qid); }
  min(9); ok('quiz: submitted at 9 min of 10', await submit(s1, qid), true);
  min(11.5); ok('quiz: submitted at 11.5 min (inside 2 min grace)', await submit(s2, qid), true);
  min(12.5); ok('quiz: submitted at 12.5 min refused', await submit(s3, qid), false);
  min(90); ok('quiz: submitted 90 min after start refused (old script 4 case)', await submit(s4, qid), false);
  min(90); ok('quiz: browser claims it started 1 min ago: still refused', await submit(s4, qid, iso(-1)), false);
  off = 0;
  const sess = mockSessions.find(x => x.examId === qid && x.studentId === 'usr-stu-1')!;
  const att: any = (await A.getQuizAttemptsAction(F, qid) as any[]).find((a: any) => a.studentId === 'usr-stu-1');
  checks.push(['quiz: stored start time is the server session start', !!att && att.startedAt === sess.startedAt]);

  // Re-attempt grant: fresh timer
  min(30); ok('quiz: owner grants a re-attempt to the timed-out student', await A.grantReattemptAction(F, { kind: 'quiz', examId: qid, studentId: 'usr-stu-3', hours: 2 }), true);
  await X.startExamSessionAction(s3, 'quiz', qid);
  min(35); ok('quiz: re-attempt 5 min into the new session accepted', await submit(s3, qid), true);
  min(45); ok('quiz: second grant for usr-stu-4', await A.grantReattemptAction(F, { kind: 'quiz', examId: qid, studentId: 'usr-stu-4', hours: 2 }), true);
  await X.startExamSessionAction(s4, 'quiz', qid);
  min(58); ok('quiz: re-attempt 13 min into the new session refused', await submit(s4, qid), false);
  off = 0;

  // Student opened the exam before it started: the clock starts at the opening time
  const early: any = await quiz({ startTime: iso(30) }); const s5 = S('usr-stu-5'); const s5a = S('usr-stu-6');
  // usr-stu-5/6 are section B; open this one to all sections
  await A.saveQuizAction(F, { ...early.data, sections: [] });
  await X.startExamSessionAction(s5, 'quiz', early.data.id); await X.startExamSessionAction(s5a, 'quiz', early.data.id);
  min(38); ok('quiz: session started 30 min early, submitted 8 min after opening', await submit(s5, early.data.id), true);
  min(43); ok('quiz: session started 30 min early, submitted 13 min after opening refused', await submit(s5a, early.data.id), false);
  off = 0;

  // Coding exam: 20 minutes, 1 minute grace
  const ex: any = await A.saveCodingExamAction(F, { title: 'E', courseId: 'course-1', courseName: '', courseCode: '', duration: 20, startTime: iso(-1), endTime: iso(600), problems: [{ id: 'p1', examId: '', title: 'p', statement: '', inputFormat: '', outputFormat: '', constraints: '', sampleTestCases: [{ id: 's1', input: '1', expectedOutput: '1', isHidden: false, points: 0 }], hiddenTestCases: [{ id: 'h1', input: '2', expectedOutput: '2', isHidden: true, points: 10 }], timeLimit: 2, memoryLimit: 128, maxPoints: 10, difficulty: 'easy' }], totalPoints: 10, batch: '', section: '', isPublished: true, allowedLanguages: ['python'], academicYear: 2, sections: ['A'] } as any);
  const eid = ex.data.id; const code = { examId: eid, problemId: 'p1', language: 'python' as const, code: 'print(input())' };
  const c1 = S('usr-stu-1'), c2 = S('usr-stu-2'), c3 = S('usr-stu-3');
  for (const s of [c1, c2, c3]) { off = 0; await X.startExamSessionAction(s, 'coding', eid); }
  min(19); ok('coding: run at 19 min of 20', await A.runCodeAction(c1, code), true);
  min(20.5); ok('coding: submit at 20.5 min (inside 1 min grace)', await A.submitCodeAction(c1, code), true);
  min(21.5); ok('coding: run at 21.5 min refused', await A.runCodeAction(c2, code), false);
  min(21.6); ok('coding: submit at 21.6 min refused', await A.submitCodeAction(c2, code), false);
  min(90); ok('coding: submit 90 min after start refused', await A.submitCodeAction(c3, code), false);
  min(95); ok('coding: owner grants a re-attempt', await A.grantReattemptAction(F, { kind: 'coding', examId: eid, studentId: 'usr-stu-3', hours: 2 }), true);
  await X.startExamSessionAction(c3, 'coding', eid);
  min(100); ok('coding: re-attempt 5 min into the new session accepted', await A.submitCodeAction(c3, code), true);
  off = 0;

  const out = { checks: checks.length, ok: checks.filter(c => c[1]).length, fail: checks.filter(c => !c[1]).map(c => `${c[0]} (${c[2] || 'succeeded'})`), names: checks.map(c => c[0]) };
  writeFileSync('paper-tests/results/exam_duration.json', JSON.stringify(out, null, 1));
  log(JSON.stringify({ ...out, names: undefined }, null, 1));
  process.exit(out.fail.length ? 1 : 0);
})().catch(e => { log(e); process.exit(1); });
