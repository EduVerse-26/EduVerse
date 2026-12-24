'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ArrowLeft, ChevronLeft, ChevronRight, Clock, CheckCircle2, XCircle, Trophy, AlertTriangle, Send, HelpCircle } from 'lucide-react';
import { formatCountdown } from '@eduverse/utils';
import { toast } from 'sonner';
import { useServerAuth } from '@/lib/use-server-auth';
import { getQuizForStudentAction, submitQuizAttemptAction } from '@/lib/assessments-actions';
import { formatWhen } from '@/components/assessments/shared';
import { useExamMode } from '@/components/exam-mode/use-exam-mode';
import { ExamModeShell, ExamModeRules } from '@/components/exam-mode/exam-mode-shell';

type Stage = 'intro' | 'taking';

export default function TakeQuizPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { auth, ready } = useServerAuth();

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['studentQuiz', id],
    queryFn: () => getQuizForStudentAction(auth, id),
    enabled: ready,
  });
  const view = data?.success ? data.data : null;
  const quiz = view?.quiz;

  const storageKey = `eduverse_quiz_${id}`;
  const [stage, setStage] = useState<Stage>('intro');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [startedAt, setStartedAt] = useState<string>('');
  const [current, setCurrent] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resumable, setResumable] = useState(false);
  const submittedRef = useRef(false);
  const examFinishRef = useRef<() => Promise<void>>(async () => {});

  // Resume an in-progress attempt after a refresh
  useEffect(() => {
    if (!quiz || view?.attempt) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      // Progress saved before a faculty-granted re-attempt belongs to the old attempt
      const stale = saved?.startedAt && view?.grant && new Date(saved.startedAt).getTime() < new Date(view.grant.createdAt).getTime();
      if (stale) {
        sessionStorage.removeItem(storageKey);
      } else if (saved?.startedAt) {
        setAnswers(saved.answers || {});
        setStartedAt(saved.startedAt);
        setResumable(true);
      }
    } catch { /* ignore */ }
  }, [quiz, view?.attempt, view?.grant, storageKey]);

  // Personal window from a re-attempt grant replaces the quiz closing time
  const closesAt = view?.grant?.availableUntil || quiz?.endTime || '';

  useEffect(() => {
    if (stage === 'taking' && startedAt) sessionStorage.setItem(storageKey, JSON.stringify({ answers, startedAt }));
  }, [answers, startedAt, stage, storageKey]);

  // Deadline = start + duration, but never later than the quiz closing time
  const deadline = useMemo(() => {
    if (!quiz || !startedAt) return 0;
    const byDuration = new Date(startedAt).getTime() + quiz.duration * 60_000;
    const close = closesAt ? new Date(closesAt).getTime() : Infinity;
    return Math.min(byDuration, close);
  }, [quiz, startedAt, closesAt]);

  const submit = useMutation({
    mutationFn: () => submitQuizAttemptAction(auth, { quizId: id, answers, startedAt }),
    onSuccess: async (res) => {
      if (!res.success) { toast.error(res.error); submittedRef.current = false; if (/already submitted/i.test(res.error)) { sessionStorage.removeItem(storageKey); refetch(); } return; }
      sessionStorage.removeItem(storageKey);
      await examFinishRef.current();
      toast.success(`Submitted! You scored ${res.data.score}/${res.data.totalPoints}`);
      queryClient.invalidateQueries({ queryKey: ['myQuizAttempts'] });
      queryClient.invalidateQueries({ queryKey: ['quizzes'] });
      setConfirmOpen(false);
      await refetch();
    },
    onError: () => { submittedRef.current = false; toast.error('Submission failed. Check your connection and try again.'); },
  });

  const doSubmit = useCallback(() => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    submit.mutate();
  }, [submit]);

  // Fullscreen exam mode: 3 warnings, then auto-submit
  const examMode = useExamMode({ kind: 'quiz', examId: id, onTerminate: () => doSubmit() });
  examFinishRef.current = examMode.finish;

  const beginExam = async () => {
    const session = await examMode.start();
    if (!session) return;
    // The countdown follows the server's start time, which is what the server enforces
    setStartedAt(session.startedAt || startedAt || new Date().toISOString());
    setStage('taking');
  };

  // Timer with auto-submit
  useEffect(() => {
    if (stage !== 'taking' || !examMode.active || !deadline || view?.attempt) return;
    const tick = () => {
      const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
      setTimeLeft(left);
      if (left <= 0) { toast.warning('Time is up — submitting your answers.'); doSubmit(); }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [stage, examMode.active, deadline, view?.attempt, doSubmit]);


  if (isLoading || !ready) return <div className="space-y-3 max-w-3xl mx-auto"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-64 w-full" /></div>;

  if (!view || !quiz) {
    return (
      <Card className="max-w-lg mx-auto border border-border/70"><CardContent className="py-12 text-center space-y-3">
        <AlertTriangle className="w-8 h-8 mx-auto text-muted-foreground" />
        <p className="text-sm font-semibold">{data && !data.success ? data.error : 'Quiz not found'}</p>
        <Button asChild variant="outline" size="sm"><Link href="/student/quizzes">Back to quizzes</Link></Button>
      </CardContent></Card>
    );
  }

  // ---------- Results ----------
  if (view.attempt) {
    const a = view.attempt;
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <Button variant="ghost" size="sm" className="gap-1 -ml-2" onClick={() => router.push('/student/quizzes')}><ArrowLeft className="w-4 h-4" />All quizzes</Button>
        <Card className="border border-border/70">
          <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold">{quiz.title}</h2>
              <p className="text-xs text-muted-foreground">{quiz.courseCode} • Submitted {formatWhen(a.submittedAt)}</p>
            </div>
            <div className="flex items-center gap-3">
              <Trophy className="w-8 h-8 text-amber-500" />
              <div>
                <p className="text-2xl font-bold tabular-nums">{a.score}/{a.totalPoints}</p>
                <p className="text-xs text-muted-foreground">{a.percentage}%</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <div className="space-y-3">
          {quiz.questions.map((q, i) => {
            const given = a.answers[q.id] || '';
            const ok = !!given && given.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
            return (
              <Card key={q.id} className={`border ${ok ? 'border-emerald-500/30' : 'border-destructive/30'}`}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start gap-2">
                    {ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> : <XCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />}
                    <p className="text-sm font-medium flex-1">Q{i + 1}. {q.text}</p>
                    <Badge variant="outline" className="text-[10px] shrink-0">{ok ? q.points : 0}/{q.points}</Badge>
                  </div>
                  <div className="pl-6 text-xs space-y-0.5">
                    <p>Your answer: <span className={ok ? 'text-emerald-600 font-medium' : 'text-destructive font-medium'}>{given || 'Not answered'}</span></p>
                    {!ok && <p>Correct answer: <span className="text-emerald-600 font-medium">{q.correctAnswer}</span></p>}
                    {q.explanation && <p className="text-muted-foreground pt-1">{q.explanation}</p>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    );
  }

  // ---------- Not open ----------
  if (view.status !== 'open') {
    return (
      <Card className="max-w-lg mx-auto border border-border/70"><CardContent className="py-12 text-center space-y-3">
        <Clock className="w-8 h-8 mx-auto text-muted-foreground" />
        <p className="text-sm font-semibold">{view.status === 'upcoming' ? `This quiz opens ${formatWhen(quiz.startTime)}` : 'This quiz has closed'}</p>
        <Button asChild variant="outline" size="sm"><Link href="/student/quizzes">Back to quizzes</Link></Button>
      </CardContent></Card>
    );
  }

  // ---------- Intro ----------
  if (stage === 'intro' || !examMode.active) {
    const minutesLeftInWindow = closesAt ? Math.floor((new Date(closesAt).getTime() - Date.now()) / 60000) : Infinity;
    return (
      <Card className="max-w-xl mx-auto border border-border/70">
        <CardHeader>
          <CardTitle>{quiz.title}</CardTitle>
          <CardDescription>{quiz.courseCode} • {quiz.courseName} • {quiz.facultyName}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-muted/40 p-3"><p className="text-lg font-bold">{quiz.questions.length}</p><p className="text-[10px] text-muted-foreground uppercase">Questions</p></div>
            <div className="rounded-xl bg-muted/40 p-3"><p className="text-lg font-bold">{quiz.duration}m</p><p className="text-[10px] text-muted-foreground uppercase">Time limit</p></div>
            <div className="rounded-xl bg-muted/40 p-3"><p className="text-lg font-bold">{quiz.totalPoints}</p><p className="text-[10px] text-muted-foreground uppercase">Points</p></div>
          </div>
          {view.grant && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-xs text-sky-700 dark:text-sky-400">
              Your faculty has allowed you to attempt this quiz until <strong>{formatWhen(view.grant.availableUntil)}</strong>.
              {view.grant.reason ? ` Reason: ${view.grant.reason}` : ''}
            </div>
          )}
          <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-4">
            <li>You can attempt this quiz <strong className="text-foreground">only once</strong>.</li>
            <li>The timer starts when you click Start and keeps running if you leave the page.</li>
            <li>Your answers are submitted automatically when time runs out.</li>
            {minutesLeftInWindow < quiz.duration && <li className="text-amber-600">The quiz closes in {minutesLeftInWindow} minutes, so you&apos;ll have less than the full time.</li>}
          </ul>
          <ExamModeRules />
          <Button className="w-full" onClick={beginExam} disabled={examMode.starting}>
            {examMode.starting ? 'Starting…' : resumable ? 'Resume Quiz in Exam Mode' : 'Start Quiz in Exam Mode'}
          </Button>
        </CardContent>
      </Card>
    );
  }

  // ---------- Taking ----------
  const q = quiz.questions[current];
  const answeredCount = quiz.questions.filter(x => (answers[x.id] || '').trim()).length;
  const unanswered = quiz.questions.length - answeredCount;
  const setAnswer = (v: string) => setAnswers(p => ({ ...p, [q.id]: v }));

  return (
    <ExamModeShell exam={examMode} title={quiz.title}>
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3 sticky top-0 z-10 bg-background/95 backdrop-blur py-2">
        <div className="min-w-0">
          <h2 className="font-semibold truncate">{quiz.title}</h2>
          <p className="text-[11px] text-muted-foreground">{answeredCount}/{quiz.questions.length} answered</p>
        </div>
        <div className={`flex items-center gap-1.5 font-mono text-sm px-3 py-1.5 rounded-xl border ${timeLeft <= 60 ? 'border-destructive/40 text-destructive bg-destructive/5' : 'border-border/70'}`}>
          <Clock className="w-4 h-4" />{formatCountdown(timeLeft)}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {quiz.questions.map((x, i) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setCurrent(i)}
            className={`w-8 h-8 rounded-lg text-xs font-medium border transition-colors ${
              i === current ? 'bg-primary text-primary-foreground border-primary'
                : (answers[x.id] || '').trim() ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                : 'bg-background border-border/70 text-muted-foreground'
            }`}
          >
            {i + 1}
          </button>
        ))}
      </div>

      <Card className="border border-border/70">
        <CardContent className="p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-medium">Q{current + 1}. {q.text}</p>
            <Badge variant="outline" className="text-[10px] shrink-0">{q.points} pt{q.points === 1 ? '' : 's'}</Badge>
          </div>
          {q.type === 'short_answer' ? (
            <Input value={answers[q.id] || ''} onChange={(e) => setAnswer(e.target.value)} placeholder="Type your answer" className="h-10" autoFocus />
          ) : (
            <div className="space-y-2">
              {(q.options || []).map(opt => {
                const on = answers[q.id] === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setAnswer(opt)}
                    className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-colors ${
                      on ? 'border-primary bg-primary/5 text-foreground' : 'border-border/70 hover:bg-muted/40'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <Button variant="outline" size="sm" onClick={() => setCurrent(c => c - 1)} disabled={current === 0} className="gap-1"><ChevronLeft className="w-4 h-4" />Previous</Button>
        {current < quiz.questions.length - 1 ? (
          <Button size="sm" onClick={() => setCurrent(c => c + 1)} className="gap-1">Next<ChevronRight className="w-4 h-4" /></Button>
        ) : (
          <Button size="sm" onClick={() => setConfirmOpen(true)} className="gap-1.5"><Send className="w-4 h-4" />Submit Quiz</Button>
        )}
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md z-[130]" overlayClassName="z-[125]">
          <DialogHeader>
            <DialogTitle>Submit quiz?</DialogTitle>
            <DialogDescription>
              {unanswered > 0
                ? `You have ${unanswered} unanswered question${unanswered === 1 ? '' : 's'}. You can't change answers after submitting.`
                : "You've answered every question. You can't change answers after submitting."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setConfirmOpen(false)} disabled={submit.isPending}>Keep working</Button>
            <Button size="sm" onClick={doSubmit} disabled={submit.isPending}>{submit.isPending ? 'Submitting…' : 'Submit'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {!quiz.questions.length && <p className="text-xs text-muted-foreground flex items-center gap-1"><HelpCircle className="w-3.5 h-3.5" />This quiz has no questions.</p>}
    </div>
    </ExamModeShell>
  );
}
