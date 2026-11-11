'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { CodingExam, CodingProblem, TestCase, ProgrammingLanguage, CodeSubmission } from '@eduverse/types';
import { getVerdictLabel } from '@eduverse/utils';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Code2, Plus, Clock, TerminalSquare, Calendar, PlaySquare, Settings2, Pencil, Trash2, Eye, EyeOff,
  Copy, ChevronDown, ChevronUp, X, Lock, Award,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import {
  listCodingExamsAction, saveCodingExamAction, deleteCodingExamAction, setCodingExamPublishedAction,
  getCodeSubmissionsAction, getFacultyTeachingOptionsAction, type TeachingOption,
} from '@/lib/assessments-actions';
import {
  CourseAudienceFields, AudienceBadge, ConfirmDialog, StatTile, fieldLabel, textareaCls,
  toLocalInput, fromLocalInput, formatWhen, scheduleStatus,
} from '@/components/assessments/shared';
import { AiGeneratePanel } from '@/components/assessments/ai-generate-panel';
import { getExamSessionsAction } from '@/lib/exam-session-actions';
import { ExamIntegrityBadge } from '@/components/exam-mode/exam-integrity-badge';
import { GrantAttemptButton, ExamAccessPanel } from '@/components/assessments/reattempt-panel';

const LANGUAGES: { value: ProgrammingLanguage; label: string }[] = [
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'cpp', label: 'C++' },
  { value: 'c', label: 'C' },
  { value: 'javascript', label: 'JavaScript' },
];

const DIFFICULTY_TONE = { easy: 'success', medium: 'warning', hard: 'destructive' } as const;

const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function blankTestCase(isHidden: boolean): TestCase {
  return { id: uid('tc'), input: '', expectedOutput: '', isHidden, points: isHidden ? 10 : 0 };
}

function blankProblem(examId = ''): CodingProblem {
  return {
    id: uid('prob'), examId, title: '', statement: '', inputFormat: '', outputFormat: '', constraints: '',
    sampleTestCases: [blankTestCase(false)], hiddenTestCases: [blankTestCase(true)],
    timeLimit: 2, memoryLimit: 256, maxPoints: 10, difficulty: 'easy',
  };
}

function blankExam(): CodingExam {
  return {
    id: '', title: '', courseId: '', courseName: '', courseCode: '', facultyId: '', facultyName: '',
    duration: 120, startTime: '', endTime: '', problems: [blankProblem()], totalPoints: 0,
    batch: '', section: '', isPublished: false, allowedLanguages: ['python', 'java', 'cpp'],
  };
}

const problemPoints = (p: CodingProblem) =>
  [...p.sampleTestCases, ...p.hiddenTestCases].reduce((a, t) => a + (Number(t.points) || 0), 0);

function validateExam(e: CodingExam, forPublish: boolean): string[] {
  const errs: string[] = [];
  if (!e.title.trim()) errs.push('Exam title is required.');
  if (!e.courseId) errs.push('Select a course.');
  if (!e.academicYear) errs.push('Select the year (Assign To).');
  if (!e.allowedLanguages.length) errs.push('Allow at least one programming language.');
  if (!e.duration || e.duration < 1) errs.push('Duration must be at least 1 minute.');
  if (e.startTime && e.endTime && new Date(e.endTime) <= new Date(e.startTime)) errs.push('End time must be after start time.');
  if (forPublish) {
    if (!e.problems.length) errs.push('Add at least one problem before publishing.');
    if (!e.startTime || !e.endTime) errs.push('Set a start and end time before publishing.');
  }
  e.problems.forEach((p, i) => {
    const n = `Problem ${i + 1}`;
    if (!p.title.trim()) errs.push(`${n}: title is required.`);
    if (!p.statement.trim()) errs.push(`${n}: problem statement is required.`);
    if (!p.sampleTestCases.length) errs.push(`${n}: add at least one sample test case.`);
    if (!p.hiddenTestCases.length) errs.push(`${n}: add at least one hidden test case.`);
    [...p.sampleTestCases, ...p.hiddenTestCases].forEach((t, j) => {
      if (!t.expectedOutput.trim()) errs.push(`${n}: test case ${j + 1} needs an expected output.`);
      if (t.points < 0) errs.push(`${n}: test case points cannot be negative.`);
    });
    if (problemPoints(p) <= 0) errs.push(`${n}: test cases must be worth at least 1 point in total.`);
    if (!p.timeLimit || p.timeLimit <= 0) errs.push(`${n}: time limit must be greater than 0.`);
    if (!p.memoryLimit || p.memoryLimit <= 0) errs.push(`${n}: memory limit must be greater than 0.`);
  });
  return errs;
}

// ============================================================
// Test case list editor
// ============================================================

function TestCaseList({
  cases,
  hidden,
  onChange,
}: {
  cases: TestCase[];
  hidden: boolean;
  onChange: (cases: TestCase[]) => void;
}) {
  const update = (id: string, patch: Partial<TestCase>) => onChange(cases.map(c => (c.id === id ? { ...c, ...patch } : c)));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-[11px] font-semibold flex items-center gap-1.5">
          {hidden ? <><Lock className="w-3 h-3" /> Hidden test cases</> : 'Sample test cases (visible to students)'}
        </Label>
        <Button type="button" variant="ghost" size="sm" className="h-7 text-[11px] gap-1" onClick={() => onChange([...cases, blankTestCase(hidden)])}>
          <Plus className="w-3 h-3" /> Add
        </Button>
      </div>
      {cases.map((tc, i) => (
        <div key={tc.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-start">
          <textarea value={tc.input} onChange={(e) => update(tc.id, { input: e.target.value })} placeholder={`Input #${i + 1}`} rows={2} className={`${textareaCls} font-mono`} />
          <textarea value={tc.expectedOutput} onChange={(e) => update(tc.id, { expectedOutput: e.target.value })} placeholder="Expected output" rows={2} className={`${textareaCls} font-mono`} />
          <div className="flex flex-col items-center gap-1">
            <Input type="number" min={0} value={tc.points} onChange={(e) => update(tc.id, { points: Number(e.target.value) })} className="h-8 w-16 text-xs rounded-lg" title="Points" />
            <span className="text-[9px] text-muted-foreground">pts</span>
            <Button type="button" variant="ghost" size="icon" className="h-6 w-6 hover:text-destructive" onClick={() => onChange(cases.filter(c => c.id !== tc.id))} title="Remove">
              <X className="w-3 h-3" />
            </Button>
          </div>
        </div>
      ))}
      {!cases.length && <p className="text-[10px] text-muted-foreground">No {hidden ? 'hidden' : 'sample'} test cases yet.</p>}
    </div>
  );
}

// ============================================================
// Exam editor
// ============================================================

function ExamEditorDialog({
  initial,
  teachingOptions,
  onClose,
  onSaved,
}: {
  initial: CodingExam;
  teachingOptions: TeachingOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { auth } = useServerAuth();
  const [exam, setExam] = useState<CodingExam>(initial);
  const [openProblem, setOpenProblem] = useState<string | null>(initial.problems[0]?.id ?? null);
  const [errors, setErrors] = useState<string[]>([]);
  const isEdit = !!initial.id;
  const totalPoints = exam.problems.reduce((a, p) => a + problemPoints(p), 0);

  const saveMutation = useMutation({
    mutationFn: (publish: boolean) => saveCodingExamAction(auth, {
      ...exam,
      isPublished: publish,
      problems: exam.problems.map(p => ({
        ...p,
        examId: exam.id || p.examId,
        title: p.title.trim(),
        maxPoints: problemPoints(p),
        sampleTestCases: p.sampleTestCases.map(t => ({ ...t, isHidden: false })),
        hiddenTestCases: p.hiddenTestCases.map(t => ({ ...t, isHidden: true })),
      })),
    }),
    onSuccess: (res, publish) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(publish ? 'Exam saved & published' : 'Exam saved');
      onSaved();
    },
    onError: () => toast.error('Failed to save exam'),
  });

  const handleSave = (publish: boolean) => {
    const errs = validateExam(exam, publish);
    setErrors(errs);
    if (errs.length) return;
    saveMutation.mutate(publish);
  };

  const updateP = (id: string, patch: Partial<CodingProblem>) =>
    setExam(e => ({ ...e, problems: e.problems.map(p => (p.id === id ? { ...p, ...patch } : p)) }));

  const toggleLang = (lang: ProgrammingLanguage) =>
    setExam(e => ({
      ...e,
      allowedLanguages: e.allowedLanguages.includes(lang) ? e.allowedLanguages.filter(l => l !== lang) : [...e.allowedLanguages, lang],
    }));

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saveMutation.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Configure Coding Exam' : 'Create Coding Exam'}</DialogTitle>
          <DialogDescription>
            {exam.problems.length} problem{exam.problems.length === 1 ? '' : 's'} • {totalPoints} total points
          </DialogDescription>
        </DialogHeader>

        {/* Exam details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label className={fieldLabel}>Exam Title</Label>
            <Input value={exam.title} onChange={(e) => setExam(p => ({ ...p, title: e.target.value }))} placeholder="e.g. Lab Test 1 — Arrays & Strings" className="h-9 text-xs rounded-xl" />
          </div>
          <div className="sm:col-span-2">
            <CourseAudienceFields
              options={teachingOptions}
              value={exam}
              onChange={(patch) => setExam(p => ({ ...p, ...patch }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Starts At</Label>
            <Input type="datetime-local" value={toLocalInput(exam.startTime)} onChange={(e) => setExam(p => ({ ...p, startTime: fromLocalInput(e.target.value) }))} className="h-9 text-xs rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Ends At</Label>
            <Input type="datetime-local" value={toLocalInput(exam.endTime)} onChange={(e) => setExam(p => ({ ...p, endTime: fromLocalInput(e.target.value) }))} className="h-9 text-xs rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Duration (minutes)</Label>
            <Input type="number" min={1} value={exam.duration || ''} onChange={(e) => setExam(p => ({ ...p, duration: Number(e.target.value) }))} className="h-9 text-xs rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label className={fieldLabel}>Allowed Languages</Label>
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGES.map(l => {
                const on = exam.allowedLanguages.includes(l.value);
                return (
                  <button
                    key={l.value}
                    type="button"
                    onClick={() => toggleLang(l.value)}
                    className={`text-[11px] font-mono px-2.5 py-1 rounded-lg border transition-colors ${
                      on ? 'bg-primary/10 border-primary/40 text-primary' : 'bg-background border-border/70 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <AiGeneratePanel
          mode="coding"
          courseName={exam.courseName ? `${exam.courseCode} ${exam.courseName}` : undefined}
          languages={exam.allowedLanguages}
          onGenerated={({ suggestedTitle, problems }) => {
            setExam(e => {
              // Drop untouched blank problems before appending the generated ones
              const kept = e.problems.filter(p => p.title.trim() || p.statement.trim());
              return {
                ...e,
                title: e.title.trim() ? e.title : suggestedTitle,
                problems: [...kept, ...problems.map(p => ({ ...p, examId: e.id }))],
              };
            });
            setOpenProblem(problems[0]?.id ?? null);
          }}
        />

        {/* Problems */}
        <div className="space-y-3 pt-2">
          <Label className={fieldLabel}>Problems</Label>
          {exam.problems.map((p, idx) => {
            const isOpen = openProblem === p.id;
            return (
              <div key={p.id} className="rounded-xl border border-border/70 bg-muted/10">
                <div className="flex items-center gap-2 px-3 py-2.5">
                  <button type="button" onClick={() => setOpenProblem(isOpen ? null : p.id)} className="flex-1 flex items-center gap-2 text-left min-w-0">
                    {isOpen ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
                    <span className="text-xs font-bold text-primary">P{idx + 1}</span>
                    <span className="text-xs font-medium truncate">{p.title || 'Untitled problem'}</span>
                    <Badge variant={DIFFICULTY_TONE[p.difficulty]} className="text-[9px] capitalize">{p.difficulty}</Badge>
                    <span className="text-[10px] text-muted-foreground ml-auto shrink-0">{problemPoints(p)} pts • {p.sampleTestCases.length + p.hiddenTestCases.length} tests</span>
                  </button>
                  <Button
                    type="button" variant="ghost" size="icon" className="h-7 w-7" title="Duplicate"
                    onClick={() => setExam(e => {
                      const ps = [...e.problems];
                      const copy: CodingProblem = {
                        ...p, id: uid('prob'), title: `${p.title} (Copy)`,
                        sampleTestCases: p.sampleTestCases.map(t => ({ ...t, id: uid('tc') })),
                        hiddenTestCases: p.hiddenTestCases.map(t => ({ ...t, id: uid('tc') })),
                      };
                      ps.splice(idx + 1, 0, copy);
                      return { ...e, problems: ps };
                    })}
                  ><Copy className="w-3.5 h-3.5" /></Button>
                  <Button
                    type="button" variant="ghost" size="icon" className="h-7 w-7 hover:text-destructive" title="Remove"
                    onClick={() => setExam(e => ({ ...e, problems: e.problems.filter(x => x.id !== p.id) }))}
                  ><Trash2 className="w-3.5 h-3.5" /></Button>
                </div>

                {isOpen && (
                  <div className="px-3 pb-3 space-y-3 border-t border-border/60 pt-3">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label className="text-[11px] font-semibold">Title</Label>
                        <Input value={p.title} onChange={(e) => updateP(p.id, { title: e.target.value })} placeholder="e.g. Reverse a Linked List" className="h-8 text-xs rounded-lg" />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold">Difficulty</Label>
                        <Select value={p.difficulty} onValueChange={(v) => updateP(p.id, { difficulty: v as CodingProblem['difficulty'] })}>
                          <SelectTrigger className="h-8 text-xs rounded-lg"><SelectValue /></SelectTrigger>
                          <SelectContent className="rounded-xl text-xs">
                            <SelectItem value="easy">Easy</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="hard">Hard</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1.5">
                          <Label className="text-[11px] font-semibold">Time (s)</Label>
                          <Input type="number" min={0.5} step={0.5} value={p.timeLimit || ''} onChange={(e) => updateP(p.id, { timeLimit: Number(e.target.value) })} className="h-8 text-xs rounded-lg" />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[11px] font-semibold">Mem (MB)</Label>
                          <Input type="number" min={16} value={p.memoryLimit || ''} onChange={(e) => updateP(p.id, { memoryLimit: Number(e.target.value) })} className="h-8 text-xs rounded-lg" />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-semibold">Problem Statement <span className="font-normal text-muted-foreground">(Markdown supported)</span></Label>
                      <textarea value={p.statement} onChange={(e) => updateP(p.id, { statement: e.target.value })} rows={5} placeholder="Describe the problem, with an example…" className={textareaCls} />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold">Input Format</Label>
                        <textarea value={p.inputFormat} onChange={(e) => updateP(p.id, { inputFormat: e.target.value })} rows={3} className={textareaCls} />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold">Output Format</Label>
                        <textarea value={p.outputFormat} onChange={(e) => updateP(p.id, { outputFormat: e.target.value })} rows={3} className={textareaCls} />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold">Constraints</Label>
                        <textarea value={p.constraints} onChange={(e) => updateP(p.id, { constraints: e.target.value })} rows={3} className={`${textareaCls} font-mono`} />
                      </div>
                    </div>

                    <TestCaseList cases={p.sampleTestCases} hidden={false} onChange={(c) => updateP(p.id, { sampleTestCases: c })} />
                    <TestCaseList cases={p.hiddenTestCases} hidden onChange={(c) => updateP(p.id, { hiddenTestCases: c })} />
                    <p className="text-[10px] text-muted-foreground">Problem score = sum of its test case points ({problemPoints(p)} pts).</p>
                  </div>
                )}
              </div>
            );
          })}

          <Button
            type="button" variant="outline" size="sm" className="h-8 text-xs gap-1"
            onClick={() => { const np = blankProblem(exam.id); setExam(e => ({ ...e, problems: [...e.problems, np] })); setOpenProblem(np.id); }}
          >
            <Plus className="w-3.5 h-3.5" /> Add Problem
          </Button>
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
            {exam.isPublished ? 'Save & Unpublish' : 'Save as Draft'}
          </Button>
          <Button size="sm" onClick={() => handleSave(true)} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving…' : exam.isPublished ? 'Save Changes' : 'Save & Publish'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Submissions
// ============================================================

function SubmissionsDialog({ exam, onClose }: { exam: CodingExam; onClose: () => void }) {
  const { auth } = useServerAuth();
  const [openCode, setOpenCode] = useState<string | null>(null);
  const { data: submissions, isLoading } = useQuery({
    queryKey: ['codeSubmissions', exam.id],
    queryFn: () => getCodeSubmissionsAction(auth, exam.id),
  });

  const { data: sessions = [] } = useQuery({
    queryKey: ['examSessions', 'coding', exam.id],
    queryFn: () => getExamSessionsAction(auth, 'coding', exam.id),
  });
  const sessionBy = new Map(sessions.map(s => [s.studentId, s]));

  const problemTitle = (id: string) => {
    const i = exam.problems.findIndex(p => p.id === id);
    return i === -1 ? 'Unknown problem' : `P${i + 1}. ${exam.problems[i].title}`;
  };

  // Leaderboard: best score per problem per student
  const leaderboard = useMemo(() => {
    const byStudent = new Map<string, { name: string; best: Record<string, number>; count: number; last: string }>();
    (submissions || []).forEach(s => {
      const e = byStudent.get(s.studentId) || { name: s.studentName, best: {}, count: 0, last: s.submittedAt };
      e.best[s.problemId] = Math.max(e.best[s.problemId] ?? 0, s.score);
      e.count += 1;
      if (s.submittedAt > e.last) e.last = s.submittedAt;
      byStudent.set(s.studentId, e);
    });
    return [...byStudent.entries()]
      .map(([id, e]) => ({ id, ...e, total: Object.values(e.best).reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.total - a.total);
  }, [submissions]);

  const stats = useMemo(() => {
    if (!leaderboard.length) return null;
    const totals = leaderboard.map(l => l.total);
    const accepted = (submissions || []).filter(s => s.verdict === 'accepted').length;
    return {
      students: leaderboard.length,
      submissions: submissions?.length || 0,
      avg: Math.round(totals.reduce((a, b) => a + b, 0) / totals.length),
      acceptRate: Math.round((accepted / (submissions?.length || 1)) * 100),
    };
  }, [leaderboard, submissions]);

  const downloadCsv = () => {
    const header = ['Student', 'Student ID', ...exam.problems.map((p, i) => `P${i + 1} ${p.title}`), 'Total', 'Max'];
    const rows = leaderboard.map(l => [l.name, l.id, ...exam.problems.map(p => l.best[p.id] ?? 0), l.total, exam.totalPoints]);
    const csv = [header, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exam.title.replace(/\s+/g, '_')}_results.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const verdictTone = (s: CodeSubmission) => (s.verdict === 'accepted' ? 'success' : s.score > 0 ? 'warning' : 'destructive');

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Submissions — {exam.title}</DialogTitle>
          <DialogDescription>{exam.courseCode} • Batch {exam.batch} • Section {exam.section} • {exam.totalPoints} points</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="space-y-2"><Skeleton className="h-16 w-full" /><Skeleton className="h-40 w-full" /></div>
        ) : !stats ? (
          <div className="py-12 text-center">
            <PlaySquare className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
            <p className="text-sm font-semibold">No submissions yet</p>
            <p className="text-xs text-muted-foreground mt-1">
              {exam.isPublished ? 'Student submissions will appear here.' : 'Publish the exam so students can attempt it.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <StatTile label="Students" value={stats.students} />
              <StatTile label="Submissions" value={stats.submissions} />
              <StatTile label="Avg Score" value={`${stats.avg}/${exam.totalPoints}`} />
              <StatTile label="Accepted" value={`${stats.acceptRate}%`} />
            </div>

            <Tabs defaultValue="leaderboard">
              <div className="flex items-center justify-between gap-2">
                <TabsList>
                  <TabsTrigger value="leaderboard" className="text-xs">Leaderboard</TabsTrigger>
                  <TabsTrigger value="all" className="text-xs">All Submissions</TabsTrigger>
                </TabsList>
                <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={downloadCsv}>Export CSV</Button>
              </div>

              <TabsContent value="leaderboard" className="mt-3">
                <div className="rounded-xl border border-border/70 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/30 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="text-left px-3 py-2 font-semibold">#</th>
                        <th className="text-left px-3 py-2 font-semibold">Student</th>
                        {exam.problems.map((p, i) => (
                          <th key={p.id} className="text-center px-2 py-2 font-semibold" title={p.title}>P{i + 1}</th>
                        ))}
                        <th className="text-right px-3 py-2 font-semibold">Total</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {leaderboard.map((l, i) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                          <td className="px-3 py-2">
                            <p className="font-medium flex items-center gap-1.5">{l.name} <ExamIntegrityBadge session={sessionBy.get(l.id)} /></p>
                            <p className="text-[10px] text-muted-foreground">{l.count} submission{l.count === 1 ? '' : 's'}</p>
                          </td>
                          {exam.problems.map(p => {
                            const s = l.best[p.id];
                            return (
                              <td key={p.id} className={`text-center px-2 py-2 tabular-nums ${s === undefined ? 'text-muted-foreground' : s >= p.maxPoints ? 'text-emerald-600 font-semibold' : ''}`}>
                                {s === undefined ? '—' : `${s}/${p.maxPoints}`}
                              </td>
                            );
                          })}
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{l.total}/{exam.totalPoints}</td>
                          <td className="px-3 py-2 text-right">
                            <GrantAttemptButton kind="coding" examId={exam.id} mode="reattempt" student={{ id: l.id, name: l.name }} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </TabsContent>

              <TabsContent value="all" className="mt-3">
                <div className="rounded-xl border border-border/70 divide-y divide-border/60">
                  {(submissions || []).map(s => {
                    const passed = s.testCaseResults.filter(t => t.passed).length;
                    return (
                      <div key={s.id}>
                        <button type="button" onClick={() => setOpenCode(openCode === s.id ? null : s.id)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/30">
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium truncate">{s.studentName} <span className="text-muted-foreground font-normal">• {problemTitle(s.problemId)}</span></p>
                            <p className="text-[10px] text-muted-foreground">
                              {formatWhen(s.submittedAt)} • <span className="font-mono uppercase">{s.language}</span> • {passed}/{s.testCaseResults.length} tests
                              {s.executionTime !== undefined && ` • ${s.executionTime.toFixed(2)}s`}
                            </p>
                          </div>
                          <span className="text-xs tabular-nums">{s.score}/{s.maxScore}</span>
                          <Badge variant={verdictTone(s)} className="text-[10px]">{getVerdictLabel(s.verdict)}</Badge>
                          {openCode === s.id ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
                        </button>
                        {openCode === s.id && (
                          <div className="px-3 pb-3 space-y-2">
                            <pre className="text-[11px] font-mono bg-muted/40 rounded-lg p-3 overflow-x-auto max-h-72 whitespace-pre">{s.code}</pre>
                            <div className="flex flex-wrap gap-1">
                              {s.testCaseResults.map((t, i) => (
                                <span key={t.testCaseId + i} className={`text-[10px] px-1.5 py-0.5 rounded-md border ${t.passed ? 'border-emerald-500/30 text-emerald-700 dark:text-emerald-400' : 'border-destructive/30 text-destructive'}`}>
                                  {t.isHidden && <Lock className="w-2.5 h-2.5 inline mr-0.5 -mt-0.5" />}TC{i + 1}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </TabsContent>
            </Tabs>
          </div>
        )}

        {!isLoading && (
          <div className="pt-4 border-t border-border/60">
            <ExamAccessPanel
              kind="coding" examId={exam.id}
              attemptedIds={new Set((submissions || []).map(s => s.studentId))}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Page
// ============================================================

export default function CodingExamsPage() {
  const { user } = useAuth();
  const { auth } = useServerAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<CodingExam | null>(null);
  const [viewing, setViewing] = useState<CodingExam | null>(null);
  const [deleting, setDeleting] = useState<CodingExam | null>(null);

  const { data: exams, isLoading } = useQuery({
    queryKey: ['facultyCodingExams', user?.id],
    queryFn: async () => {
      const res = await listCodingExamsAction(auth);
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
    queryClient.invalidateQueries({ queryKey: ['facultyCodingExams'] });
    queryClient.invalidateQueries({ queryKey: ['codingExams'] });
  };

  const publishMutation = useMutation({
    mutationFn: (e: CodingExam) => setCodingExamPublishedAction(auth, e.id, !e.isPublished),
    onSuccess: (res, e) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(e.isPublished ? 'Exam moved to draft' : 'Exam published to students');
      refresh();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (e: CodingExam) => deleteCodingExamAction(auth, e.id),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success('Exam deleted');
      setDeleting(null);
      refresh();
    },
  });

  const togglePublish = (e: CodingExam) => {
    if (!e.isPublished) {
      const errs = validateExam(e, true);
      if (errs.length) {
        toast.error(errs[0], { description: 'Open Configure to fix this before publishing.' });
        return;
      }
    }
    publishMutation.mutate(e);
  };

  const duplicate = (e: CodingExam) => setEditing({
    ...e, id: '', title: `${e.title} (Copy)`, isPublished: false,
    problems: e.problems.map(p => ({
      ...p, id: uid('prob'), examId: '',
      sampleTestCases: p.sampleTestCases.map(t => ({ ...t, id: uid('tc') })),
      hiddenTestCases: p.hiddenTestCases.map(t => ({ ...t, id: uid('tc') })),
    })),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Coding Lab Assessments</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Manage automated coding environments, test cases, and lab challenges</p>
        </div>
        <Button size="sm" className="h-9 gap-1.5" onClick={() => setEditing(blankExam())}>
          <Plus className="w-4 h-4" />
          Create Exam
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {isLoading && [0, 1, 2].map(i => <Skeleton key={i} className="h-72 rounded-2xl" />)}

        {exams?.map((exam) => {
          const sched = scheduleStatus(exam.startTime, exam.endTime);
          return (
            <Card key={exam.id} className="border border-border/70 hover:border-border transition-all shadow-xs flex flex-col justify-between">
              <CardHeader className="p-5 pb-4 border-b border-border/70 bg-muted/20">
                <div className="flex justify-between items-start mb-2">
                  <div className="flex gap-1.5">
                    <Badge variant={exam.isPublished ? 'success' : 'secondary'} className="text-[10px]">
                      {exam.isPublished ? 'Live Session' : 'Draft'}
                    </Badge>
                    {exam.isPublished && <Badge variant={sched.tone} className="text-[10px]">{sched.label}</Badge>}
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground">
                        <Settings2 className="w-3.5 h-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="text-xs">
                      <DropdownMenuItem onClick={() => setEditing(exam)}><Pencil className="w-3.5 h-3.5 mr-2" />Configure</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => togglePublish(exam)}>
                        {exam.isPublished ? <><EyeOff className="w-3.5 h-3.5 mr-2" />Unpublish</> : <><Eye className="w-3.5 h-3.5 mr-2" />Publish</>}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => duplicate(exam)}><Copy className="w-3.5 h-3.5 mr-2" />Duplicate</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setDeleting(exam)} className="text-destructive focus:text-destructive">
                        <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <CardTitle className="text-base font-semibold text-foreground line-clamp-1">{exam.title}</CardTitle>
                <CardDescription className="text-xs mt-1">
                  {exam.courseCode} • {exam.courseName}
                </CardDescription>
                <div className="pt-1.5"><AudienceBadge item={exam} /></div>
              </CardHeader>

              <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-5">
                <div className="space-y-2.5 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <TerminalSquare className="w-3.5 h-3.5 text-primary" />
                    <span>{exam.problems?.length || 0} Problems</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Award className="w-3.5 h-3.5 text-primary" />
                    <span>{exam.totalPoints} Points</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    <span>{exam.duration} Minutes Duration</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                    <span className="truncate">{formatWhen(exam.startTime)}</span>
                  </div>
                </div>

                {exam.problems.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {exam.problems.map((p, i) => (
                      <Badge key={p.id} variant={DIFFICULTY_TONE[p.difficulty]} className="text-[9px]" title={p.title}>
                        P{i + 1} · {p.difficulty}
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {exam.allowedLanguages?.map((lang) => (
                    <span key={lang} className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/60">
                      {lang}
                    </span>
                  ))}
                </div>

                <div className="pt-3 border-t border-border/60 flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1 h-8 text-xs gap-1.5" onClick={() => setViewing(exam)}>
                    <PlaySquare className="w-3.5 h-3.5" />
                    Submissions
                  </Button>
                  <Button size="sm" className="flex-1 h-8 text-xs" onClick={() => setEditing(exam)}>
                    Configure
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}

        {!isLoading && (!exams || exams.length === 0) && (
          <div className="col-span-full py-16 text-center text-muted-foreground flex flex-col items-center border border-border/70 rounded-2xl bg-card">
            <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mb-3">
              <Code2 className="w-6 h-6 text-muted-foreground" />
            </div>
            <p className="font-semibold text-sm text-foreground">No coding exams configured</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">Create hands-on programming assessments with automated test case evaluation.</p>
            <Button size="sm" className="mt-4 gap-1.5" variant="outline" onClick={() => setEditing(blankExam())}>
              <Plus className="w-4 h-4" />
              Create your first exam
            </Button>
          </div>
        )}
      </div>

      {editing && (
        <ExamEditorDialog
          key={editing.id || 'new'}
          initial={editing}
          teachingOptions={teachingOptions}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh(); }}
        />
      )}

      {viewing && <SubmissionsDialog exam={viewing} onClose={() => setViewing(null)} />}

      <ConfirmDialog
        open={!!deleting}
        title="Delete coding exam?"
        description={`"${deleting?.title}" and all of its student submissions will be permanently removed.`}
        pending={deleteMutation.isPending}
        onConfirm={() => deleting && deleteMutation.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
