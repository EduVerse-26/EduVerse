'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Quiz, QuizQuestion, QuestionType } from '@eduverse/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  HelpCircle, Plus, Clock, Users, Award, Settings2, Pencil, Trash2, Eye, EyeOff,
  CalendarClock, X, CheckCircle2, XCircle, ChevronDown, ChevronUp, ArrowUp, ArrowDown, Copy,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import {
  listQuizzesAction, saveQuizAction, deleteQuizAction, setQuizPublishedAction,
  getQuizAttemptsAction, getFacultyTeachingOptionsAction, type TeachingOption,
} from '@/lib/assessments-actions';
import {
  CourseAudienceFields, AudienceBadge, ConfirmDialog, StatTile, fieldLabel, textareaCls,
  toLocalInput, fromLocalInput, formatWhen, scheduleStatus,
} from '@/components/assessments/shared';
import { AiGeneratePanel } from '@/components/assessments/ai-generate-panel';
import { getExamSessionsAction } from '@/lib/exam-session-actions';
import { ExamIntegrityBadge } from '@/components/exam-mode/exam-integrity-badge';
import { GrantAttemptButton, ExamAccessPanel } from '@/components/assessments/reattempt-panel';
import { getQuizAttemptHistoryAction } from '@/lib/assessments-actions';

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: 'Multiple Choice',
  true_false: 'True / False',
  short_answer: 'Short Answer',
};

const uid = () => `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function blankQuestion(type: QuestionType = 'mcq'): QuizQuestion {
  if (type === 'true_false') return { id: uid(), type, text: '', options: ['True', 'False'], correctAnswer: 'True', points: 1 };
  if (type === 'short_answer') return { id: uid(), type, text: '', correctAnswer: '', points: 1 };
  return { id: uid(), type, text: '', options: ['', '', '', ''], correctAnswer: '', points: 1 };
}

function blankQuiz(): Quiz {
  return {
    id: '', title: '', courseId: '', courseName: '', courseCode: '', facultyId: '', facultyName: '',
    duration: 30, startTime: '', endTime: '', questions: [blankQuestion()], totalPoints: 0,
    batch: '', section: '', isPublished: false, attemptsCount: 0,
  };
}

/** Returns a list of human-readable problems; empty means the quiz is valid. */
function validateQuiz(q: Quiz, forPublish: boolean): string[] {
  const errs: string[] = [];
  if (!q.title.trim()) errs.push('Quiz title is required.');
  if (!q.courseId) errs.push('Select a course.');
  if (!q.academicYear) errs.push('Select the year (Assign To).');
  if (!q.duration || q.duration < 1) errs.push('Duration must be at least 1 minute.');
  if (q.startTime && q.endTime && new Date(q.endTime) <= new Date(q.startTime)) errs.push('End time must be after start time.');
  if (forPublish) {
    if (!q.questions.length) errs.push('Add at least one question before publishing.');
    if (!q.startTime || !q.endTime) errs.push('Set a start and end time before publishing.');
  }
  q.questions.forEach((qq, i) => {
    const n = `Question ${i + 1}`;
    if (!qq.text.trim()) errs.push(`${n}: question text is empty.`);
    if (!qq.points || qq.points <= 0) errs.push(`${n}: points must be greater than 0.`);
    if (qq.type === 'mcq') {
      const opts = (qq.options || []).map(o => o.trim()).filter(Boolean);
      if (opts.length < 2) errs.push(`${n}: add at least 2 options.`);
      if (new Set(opts.map(o => o.toLowerCase())).size !== opts.length) errs.push(`${n}: options must be unique.`);
      if (!qq.correctAnswer || !opts.includes(qq.correctAnswer.trim())) errs.push(`${n}: mark the correct option.`);
    } else if (!qq.correctAnswer.trim()) {
      errs.push(`${n}: set the correct answer.`);
    }
  });
  return errs;
}

/** Trim options / drop empty MCQ options before saving. */
function normalizeQuiz(q: Quiz): Quiz {
  return {
    ...q,
    questions: q.questions.map(qq => ({
      ...qq,
      text: qq.text.trim(),
      correctAnswer: qq.correctAnswer.trim(),
      explanation: qq.explanation?.trim() || undefined,
      options: qq.type === 'short_answer' ? undefined : (qq.options || []).map(o => o.trim()).filter(Boolean),
    })),
  };
}

// ============================================================
// Quiz editor
// ============================================================

function QuizEditorDialog({
  initial,
  teachingOptions,
  onClose,
  onSaved,
}: {
  initial: Quiz;
  teachingOptions: TeachingOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { auth } = useServerAuth();
  const [quiz, setQuiz] = useState<Quiz>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const isEdit = !!initial.id;
  const totalPoints = quiz.questions.reduce((a, q) => a + (Number(q.points) || 0), 0);

  const saveMutation = useMutation({
    mutationFn: (publish: boolean) => saveQuizAction(auth, { ...normalizeQuiz(quiz), isPublished: publish }),
    onSuccess: (res, publish) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(publish ? 'Quiz saved & published' : 'Quiz saved');
      onSaved();
    },
    onError: () => toast.error('Failed to save quiz'),
  });

  const handleSave = (publish: boolean) => {
    const errs = validateQuiz(quiz, publish);
    setErrors(errs);
    if (errs.length) return;
    saveMutation.mutate(publish);
  };

  const updateQ = (id: string, patch: Partial<QuizQuestion>) =>
    setQuiz(p => ({ ...p, questions: p.questions.map(q => (q.id === id ? { ...q, ...patch } : q)) }));

  const changeType = (id: string, type: QuestionType) =>
    setQuiz(p => ({
      ...p,
      questions: p.questions.map(q => (q.id === id ? { ...blankQuestion(type), id, text: q.text, points: q.points, explanation: q.explanation } : q)),
    }));

  const moveQ = (idx: number, dir: -1 | 1) =>
    setQuiz(p => {
      const qs = [...p.questions];
      const j = idx + dir;
      if (j < 0 || j >= qs.length) return p;
      [qs[idx], qs[j]] = [qs[j], qs[idx]];
      return { ...p, questions: qs };
    });

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saveMutation.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Quiz' : 'Create New Quiz'}</DialogTitle>
          <DialogDescription>
            {quiz.questions.length} question{quiz.questions.length === 1 ? '' : 's'} • {totalPoints} total points
          </DialogDescription>
        </DialogHeader>

        {isEdit && initial.attemptsCount > 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-400">
            {initial.attemptsCount} student{initial.attemptsCount === 1 ? ' has' : 's have'} already attempted this quiz. Changing questions or answers will not re-grade existing attempts.
          </div>
        )}

        {/* Quiz details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label className={fieldLabel}>Quiz Title</Label>
            <Input
              value={quiz.title}
              onChange={(e) => setQuiz(p => ({ ...p, title: e.target.value }))}
              placeholder="e.g. Unit 2 — Stacks & Queues"
              className="h-9 text-xs rounded-xl"
            />
          </div>
          <div className="sm:col-span-2">
            <CourseAudienceFields
              options={teachingOptions}
              value={quiz}
              onChange={(patch) => setQuiz(p => ({ ...p, ...patch }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Opens At</Label>
            <Input type="datetime-local" value={toLocalInput(quiz.startTime)} onChange={(e) => setQuiz(p => ({ ...p, startTime: fromLocalInput(e.target.value) }))} className="h-9 text-xs rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Closes At</Label>
            <Input type="datetime-local" value={toLocalInput(quiz.endTime)} onChange={(e) => setQuiz(p => ({ ...p, endTime: fromLocalInput(e.target.value) }))} className="h-9 text-xs rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Duration (minutes)</Label>
            <Input type="number" min={1} value={quiz.duration || ''} onChange={(e) => setQuiz(p => ({ ...p, duration: Number(e.target.value) }))} className="h-9 text-xs rounded-xl" />
          </div>
        </div>

        <AiGeneratePanel
          mode="quiz"
          courseName={quiz.courseName ? `${quiz.courseCode} ${quiz.courseName}` : undefined}
          onGenerated={({ suggestedTitle, questions }) => setQuiz(p => {
            // Drop untouched blank questions before appending the generated ones
            const kept = p.questions.filter(q => q.text.trim() || q.correctAnswer.trim());
            return { ...p, title: p.title.trim() ? p.title : suggestedTitle, questions: [...kept, ...questions] };
          })}
        />

        {/* Questions */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <Label className={fieldLabel}>Questions</Label>
          </div>

          {quiz.questions.map((q, idx) => (
            <div key={q.id} className="rounded-xl border border-border/70 p-3 space-y-3 bg-muted/10">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-primary w-6">Q{idx + 1}</span>
                <Select value={q.type} onValueChange={(v) => changeType(q.id, v as QuestionType)}>
                  <SelectTrigger className="h-8 text-xs rounded-lg w-40"><SelectValue /></SelectTrigger>
                  <SelectContent className="rounded-xl text-xs">
                    {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map(t => (
                      <SelectItem key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex items-center gap-1.5 ml-auto">
                  <Label className="text-[10px] text-muted-foreground">Points</Label>
                  <Input type="number" min={1} value={q.points || ''} onChange={(e) => updateQ(q.id, { points: Number(e.target.value) })} className="h-8 w-16 text-xs rounded-lg" />
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveQ(idx, -1)} disabled={idx === 0} title="Move up"><ArrowUp className="w-3.5 h-3.5" /></Button>
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => moveQ(idx, 1)} disabled={idx === quiz.questions.length - 1} title="Move down"><ArrowDown className="w-3.5 h-3.5" /></Button>
                  <Button
                    type="button" variant="ghost" size="icon" className="h-7 w-7" title="Duplicate"
                    onClick={() => setQuiz(p => { const qs = [...p.questions]; qs.splice(idx + 1, 0, { ...q, id: uid(), options: q.options ? [...q.options] : undefined }); return { ...p, questions: qs }; })}
                  ><Copy className="w-3.5 h-3.5" /></Button>
                  <Button
                    type="button" variant="ghost" size="icon" className="h-7 w-7 hover:text-destructive" title="Remove"
                    onClick={() => setQuiz(p => ({ ...p, questions: p.questions.filter(x => x.id !== q.id) }))}
                  ><Trash2 className="w-3.5 h-3.5" /></Button>
                </div>
              </div>

              <textarea
                value={q.text}
                onChange={(e) => updateQ(q.id, { text: e.target.value })}
                placeholder="Type the question…"
                rows={2}
                className={textareaCls}
              />

              {q.type === 'mcq' && (
                <div className="space-y-1.5">
                  <p className="text-[10px] text-muted-foreground">Select the radio button next to the correct option.</p>
                  {(q.options || []).map((opt, oi) => (
                    <div key={oi} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`correct-${q.id}`}
                        checked={!!opt.trim() && q.correctAnswer === opt}
                        disabled={!opt.trim()}
                        onChange={() => updateQ(q.id, { correctAnswer: opt })}
                        className="cursor-pointer accent-emerald-600"
                        aria-label={`Mark option ${oi + 1} correct`}
                      />
                      <Input
                        value={opt}
                        onChange={(e) => {
                          const opts = [...(q.options || [])];
                          const wasCorrect = q.correctAnswer === opts[oi];
                          opts[oi] = e.target.value;
                          updateQ(q.id, { options: opts, correctAnswer: wasCorrect ? e.target.value : q.correctAnswer });
                        }}
                        placeholder={`Option ${String.fromCharCode(65 + oi)}`}
                        className="h-8 text-xs rounded-lg"
                      />
                      <Button
                        type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0"
                        disabled={(q.options || []).length <= 2}
                        onClick={() => {
                          const opts = (q.options || []).filter((_, i) => i !== oi);
                          updateQ(q.id, { options: opts, correctAnswer: q.correctAnswer === opt ? '' : q.correctAnswer });
                        }}
                      ><X className="w-3.5 h-3.5" /></Button>
                    </div>
                  ))}
                  {(q.options || []).length < 6 && (
                    <Button type="button" variant="ghost" size="sm" className="h-7 text-[11px] gap-1" onClick={() => updateQ(q.id, { options: [...(q.options || []), ''] })}>
                      <Plus className="w-3 h-3" /> Add option
                    </Button>
                  )}
                </div>
              )}

              {q.type === 'true_false' && (
                <div className="flex gap-4 text-xs">
                  {['True', 'False'].map(v => (
                    <label key={v} className="flex items-center gap-1.5 cursor-pointer">
                      <input type="radio" name={`tf-${q.id}`} checked={q.correctAnswer === v} onChange={() => updateQ(q.id, { correctAnswer: v })} className="accent-emerald-600" />
                      {v}
                    </label>
                  ))}
                </div>
              )}

              {q.type === 'short_answer' && (
                <div className="space-y-1">
                  <Input
                    value={q.correctAnswer}
                    onChange={(e) => updateQ(q.id, { correctAnswer: e.target.value })}
                    placeholder="Expected answer"
                    className="h-8 text-xs rounded-lg"
                  />
                  <p className="text-[10px] text-muted-foreground">Graded as an exact match (case-insensitive, surrounding spaces ignored).</p>
                </div>
              )}

              <Input
                value={q.explanation || ''}
                onChange={(e) => updateQ(q.id, { explanation: e.target.value })}
                placeholder="Explanation shown after grading (optional)"
                className="h-8 text-xs rounded-lg"
              />
            </div>
          ))}

          <div className="flex flex-wrap gap-2">
            {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map(t => (
              <Button key={t} type="button" variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={() => setQuiz(p => ({ ...p, questions: [...p.questions, blankQuestion(t)] }))}>
                <Plus className="w-3.5 h-3.5" /> {QUESTION_TYPE_LABELS[t]}
              </Button>
            ))}
          </div>
        </div>

        {errors.length > 0 && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 space-y-0.5">
            {errors.slice(0, 6).map(e => <p key={e} className="text-[11px] text-destructive">• {e}</p>)}
            {errors.length > 6 && <p className="text-[11px] text-destructive">…and {errors.length - 6} more</p>}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={saveMutation.isPending}>Cancel</Button>
          <Button variant="outline" size="sm" onClick={() => handleSave(false)} disabled={saveMutation.isPending}>
            {quiz.isPublished ? 'Save & Unpublish' : 'Save as Draft'}
          </Button>
          <Button size="sm" onClick={() => handleSave(true)} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving…' : quiz.isPublished ? 'Save Changes' : 'Save & Publish'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Results
// ============================================================

function QuizResultsDialog({ quiz, onClose }: { quiz: Quiz; onClose: () => void }) {
  const { auth } = useServerAuth();
  const [expanded, setExpanded] = useState<string | null>(null);
  const { data: attempts, isLoading, refetch: refetchAttempts } = useQuery({
    queryKey: ['quizAttempts', quiz.id],
    queryFn: () => getQuizAttemptsAction(auth, quiz.id),
  });
  const { data: history = [], refetch: refetchHistory } = useQuery({
    queryKey: ['quizAttemptHistory', quiz.id],
    queryFn: () => getQuizAttemptHistoryAction(auth, quiz.id),
  });

  const { data: sessions = [] } = useQuery({
    queryKey: ['examSessions', 'quiz', quiz.id],
    queryFn: () => getExamSessionsAction(auth, 'quiz', quiz.id),
  });
  const sessionBy = new Map(sessions.map(s => [s.studentId, s]));

  const stats = useMemo(() => {
    const list = attempts || [];
    if (!list.length) return null;
    const pcts = list.map(a => a.percentage ?? 0);
    return {
      count: list.length,
      avg: Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length),
      high: Math.max(...pcts),
      low: Math.min(...pcts),
    };
  }, [attempts]);

  // Per-question accuracy
  const questionStats = useMemo(() => {
    const list = attempts || [];
    return quiz.questions.map(q => {
      const correct = list.filter(a => (a.answers[q.id] || '').trim().toLowerCase() === q.correctAnswer.trim().toLowerCase()).length;
      return { q, correct, pct: list.length ? Math.round((correct / list.length) * 100) : 0 };
    });
  }, [attempts, quiz.questions]);

  const downloadCsv = () => {
    const header = ['Student', 'Student ID', 'Score', 'Total', 'Percentage', 'Submitted At'];
    const rows = (attempts || []).map(a => [a.studentName, a.studentId, a.score ?? '', a.totalPoints, a.percentage ?? '', a.submittedAt || '']);
    const csv = [header, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${quiz.title.replace(/\s+/g, '_')}_scores.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Scores — {quiz.title}</DialogTitle>
          <DialogDescription>{quiz.courseCode} • Batch {quiz.batch} • Section {quiz.section} • {quiz.totalPoints} points</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="space-y-2"><Skeleton className="h-16 w-full" /><Skeleton className="h-40 w-full" /></div>
        ) : !stats ? (
          <div className="py-12 text-center">
            <Users className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
            <p className="text-sm font-semibold">No submissions yet</p>
            <p className="text-xs text-muted-foreground mt-1">
              {quiz.isPublished ? 'Scores will appear here as students submit.' : 'Publish the quiz so students can attempt it.'}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <StatTile label="Submissions" value={stats.count} />
              <StatTile label="Average" value={`${stats.avg}%`} />
              <StatTile label="Highest" value={`${stats.high}%`} />
              <StatTile label="Lowest" value={`${stats.low}%`} />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className={fieldLabel}>Student Scores</Label>
                <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={downloadCsv}>Export CSV</Button>
              </div>
              <div className="rounded-xl border border-border/70 divide-y divide-border/60">
                {[...(attempts || [])].sort((a, b) => (b.percentage ?? 0) - (a.percentage ?? 0)).map(a => (
                  <div key={a.id}>
                    <button
                      type="button"
                      onClick={() => setExpanded(expanded === a.id ? null : a.id)}
                      className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/30"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium truncate flex items-center gap-1.5">{a.studentName} <ExamIntegrityBadge session={sessionBy.get(a.studentId)} /></p>
                        <p className="text-[10px] text-muted-foreground">Submitted {formatWhen(a.submittedAt)}</p>
                      </div>
                      <span className="text-xs tabular-nums">{a.score ?? 0}/{a.totalPoints}</span>
                      <Badge variant={(a.percentage ?? 0) >= 75 ? 'success' : (a.percentage ?? 0) >= 40 ? 'warning' : 'destructive'} className="text-[10px] w-12 justify-center">
                        {a.percentage ?? 0}%
                      </Badge>
                      {expanded === a.id ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
                    </button>
                    {expanded === a.id && (
                      <div className="px-3 pb-3 space-y-1.5">
                        <div className="flex justify-end pb-1">
                          <GrantAttemptButton
                            kind="quiz" examId={quiz.id} mode="reattempt"
                            student={{ id: a.studentId, name: a.studentName }}
                            onGranted={() => { setExpanded(null); refetchAttempts(); refetchHistory(); }}
                          />
                        </div>
                        {quiz.questions.map((q, i) => {
                          const given = a.answers[q.id] || '';
                          const ok = given.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
                          return (
                            <div key={q.id} className="flex items-start gap-2 text-[11px]">
                              {ok ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" /> : <XCircle className="w-3.5 h-3.5 text-destructive shrink-0 mt-0.5" />}
                              <div className="min-w-0">
                                <p className="text-foreground">Q{i + 1}. {q.text}</p>
                                <p className="text-muted-foreground">
                                  Answer: <span className={ok ? 'text-emerald-600' : 'text-destructive'}>{given || '—'}</span>
                                  {!ok && <> • Correct: <span className="text-emerald-600">{q.correctAnswer}</span></>}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label className={fieldLabel}>Question Accuracy</Label>
              <div className="space-y-1.5">
                {questionStats.map(({ q, correct, pct }, i) => (
                  <div key={q.id} className="text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="truncate">Q{i + 1}. {q.text}</span>
                      <span className="tabular-nums text-muted-foreground shrink-0">{correct}/{stats.count} ({pct}%)</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-muted mt-1 overflow-hidden">
                      <div className={`h-full rounded-full ${pct >= 75 ? 'bg-emerald-500' : pct >= 40 ? 'bg-amber-500' : 'bg-destructive'}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {!isLoading && (
          <div className="space-y-4 pt-4 border-t border-border/60">
            <ExamAccessPanel
              kind="quiz" examId={quiz.id}
              attemptedIds={new Set((attempts || []).map(a => a.studentId))}
              onChanged={() => refetchAttempts()}
            />
            {history.length > 0 && (
              <div className="space-y-2">
                <Label className={fieldLabel}>Earlier attempts (archived on re-attempt)</Label>
                <div className="rounded-xl border border-border/70 divide-y divide-border/60">
                  {history.map(h => (
                    <div key={h.id} className="px-3 py-2 flex items-center gap-3 text-xs">
                      <span className="flex-1 min-w-0 truncate">
                        {h.studentName} <span className="text-muted-foreground">• submitted {formatWhen(h.submittedAt)}{h.reason ? ` • ${h.reason}` : ''}</span>
                      </span>
                      <span className="tabular-nums">{h.score ?? 0}/{h.totalPoints}</span>
                      <Badge variant="secondary" className="text-[10px]">{h.percentage ?? 0}%</Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Page
// ============================================================

export default function QuizzesPage() {
  const { user } = useAuth();
  const { auth } = useServerAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Quiz | null>(null);
  const [viewingResults, setViewingResults] = useState<Quiz | null>(null);
  const [deleting, setDeleting] = useState<Quiz | null>(null);

  const { data: quizzes, isLoading } = useQuery({
    queryKey: ['facultyQuizzes', user?.id],
    queryFn: async () => {
      const res = await listQuizzesAction(auth);
      if (!res.success) { toast.error(res.error); return []; }
      return res.data;
    },
    enabled: !!user?.id,
  });

  const { data: teachingOptions = [] } = useQuery({
    queryKey: ['facultyTeachingOptions', user?.id],
    queryFn: () => getFacultyTeachingOptionsAction(auth),
    enabled: !!user?.id,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['facultyQuizzes'] });
    queryClient.invalidateQueries({ queryKey: ['quizzes'] });
  };

  const publishMutation = useMutation({
    mutationFn: (q: Quiz) => setQuizPublishedAction(auth, q.id, !q.isPublished),
    onSuccess: (res, q) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(q.isPublished ? 'Quiz moved to draft' : 'Quiz published to students');
      refresh();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (q: Quiz) => deleteQuizAction(auth, q.id),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success('Quiz deleted');
      setDeleting(null);
      refresh();
    },
  });

  const togglePublish = (q: Quiz) => {
    if (!q.isPublished) {
      const errs = validateQuiz(q, true);
      if (errs.length) {
        toast.error(errs[0], { description: 'Open the quiz editor to fix this before publishing.' });
        return;
      }
    }
    publishMutation.mutate(q);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Continuous Quizzes</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Manage objective assessments, question pools, and student evaluations</p>
        </div>
        <Button size="sm" className="h-9 gap-1.5" onClick={() => setEditing(blankQuiz())}>
          <Plus className="w-4 h-4" />
          Create New Quiz
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {isLoading && [0, 1, 2].map(i => <Skeleton key={i} className="h-64 rounded-2xl" />)}

        {quizzes?.map((quiz) => {
          const sched = scheduleStatus(quiz.startTime, quiz.endTime);
          return (
            <Card key={quiz.id} className="border border-border/70 hover:border-border transition-all shadow-xs flex flex-col justify-between">
              <CardHeader className="p-5 pb-4 border-b border-border/70 bg-muted/20">
                <div className="flex justify-between items-start mb-2">
                  <div className="flex gap-1.5">
                    <Badge variant={quiz.isPublished ? 'success' : 'secondary'} className="text-[10px]">
                      {quiz.isPublished ? 'Published' : 'Draft Mode'}
                    </Badge>
                    {quiz.isPublished && <Badge variant={sched.tone} className="text-[10px]">{sched.label}</Badge>}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground">
                        <Settings2 className="w-3.5 h-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="text-xs">
                      <DropdownMenuItem onClick={() => setEditing(quiz)}><Pencil className="w-3.5 h-3.5 mr-2" />Edit quiz</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => togglePublish(quiz)}>
                        {quiz.isPublished ? <><EyeOff className="w-3.5 h-3.5 mr-2" />Unpublish</> : <><Eye className="w-3.5 h-3.5 mr-2" />Publish</>}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setEditing({ ...quiz, id: '', title: `${quiz.title} (Copy)`, isPublished: false, attemptsCount: 0 })}>
                        <Copy className="w-3.5 h-3.5 mr-2" />Duplicate
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setDeleting(quiz)} className="text-destructive focus:text-destructive">
                        <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <CardTitle className="text-base font-semibold text-foreground line-clamp-1">{quiz.title}</CardTitle>
                <CardDescription className="text-xs">
                  {quiz.courseCode} • {quiz.courseName}
                </CardDescription>
                <div className="pt-1.5"><AudienceBadge item={quiz} /></div>
              </CardHeader>

              <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-5">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-y-3 gap-x-2 text-xs">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <HelpCircle className="w-3.5 h-3.5 text-primary" />
                      <span>{quiz.questions?.length || 0} Questions</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Clock className="w-3.5 h-3.5 text-primary" />
                      <span>{quiz.duration} Mins</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Award className="w-3.5 h-3.5 text-primary" />
                      <span>{quiz.totalPoints} Points</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Users className="w-3.5 h-3.5 text-primary" />
                      <span>{quiz.attemptsCount || 0} Submissions</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <CalendarClock className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span className="truncate">{formatWhen(quiz.startTime)} → {formatWhen(quiz.endTime)}</span>
                  </div>
                </div>

                <div className="pt-3 border-t border-border/60 flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1 h-8 text-xs" onClick={() => setViewingResults(quiz)}>
                    Review Scores
                  </Button>
                  <Button size="sm" className="flex-1 h-8 text-xs" onClick={() => setEditing(quiz)}>
                    Edit Questions
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}

        {!isLoading && (!quizzes || quizzes.length === 0) && (
          <div className="col-span-full py-16 text-center text-muted-foreground flex flex-col items-center border border-border/70 rounded-2xl bg-card">
            <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mb-3">
              <HelpCircle className="w-6 h-6 text-muted-foreground" />
            </div>
            <p className="font-semibold text-sm text-foreground">No quizzes created yet</p>
            <p className="text-xs text-muted-foreground mt-1">Click &quot;Create New Quiz&quot; above to add your first assessment.</p>
          </div>
        )}
      </div>

      {editing && (
        <QuizEditorDialog
          key={editing.id || 'new'}
          initial={editing}
          teachingOptions={teachingOptions}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh(); }}
        />
      )}

      {viewingResults && <QuizResultsDialog quiz={viewingResults} onClose={() => setViewingResults(null)} />}

      <ConfirmDialog
        open={!!deleting}
        title="Delete quiz?"
        description={`"${deleting?.title}" and all ${deleting?.attemptsCount || 0} student submission(s) will be permanently removed.`}
        pending={deleteMutation.isPending}
        onConfirm={() => deleting && deleteMutation.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
