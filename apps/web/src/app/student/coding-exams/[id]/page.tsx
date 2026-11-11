'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery, useMutation } from '@tanstack/react-query';
import { runCode } from '@eduverse/api';
import { getCodingExamAction, submitCodeAction, getMyGrantsAction, runCodeAction, getMyCodeSubmissionsAction } from '@/lib/assessments-actions';
import { finishExamSessionAction, getMyExamStatusAction } from '@/lib/exam-session-actions';
import { useServerAuth } from '@/lib/use-server-auth';
import { DEFAULT_CODE_TEMPLATES, PROGRAMMING_LANGUAGES } from '@eduverse/config';
import { formatCountdown, getVerdictLabel, getVerdictColor } from '@eduverse/utils';
import type { ProgrammingLanguage, Verdict } from '@eduverse/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import {
  Play, Send, Clock, ChevronLeft, ChevronRight, CheckCircle2, XCircle,
  AlertTriangle, Timer, Code2, FileText, Terminal, Maximize2, Minimize2,
} from 'lucide-react';
import { toast } from 'sonner';
import dynamic from 'next/dynamic';
import { useExamMode, CLIPBOARD_ZONE_ATTR } from '@/components/exam-mode/use-exam-mode';
import { ExamModeShell, ExamModeRules } from '@/components/exam-mode/exam-mode-shell';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { formatWhen } from '@/components/assessments/shared';
import { CodingResults } from '@/components/assessments/coding-results';

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), { ssr: false });

export default function CodingExamPage() {
  const params = useParams();
  const { auth, ready } = useServerAuth();
  const examId = params.id as string;

  const { data: exam, isLoading } = useQuery({
    queryKey: ['codingExam', examId],
    queryFn: () => getCodingExamAction(auth, examId),
    enabled: ready,
  });

  const { data: grants = {}, isLoading: grantsLoading } = useQuery({ queryKey: ['myGrants', 'coding'], queryFn: () => getMyGrantsAction(auth, 'coding'), enabled: ready });
  const grant = grants[examId];
  const { data: myStatus = {}, isLoading: statusLoading } = useQuery({
    queryKey: ['myExamStatus', 'coding'],
    queryFn: () => getMyExamStatusAction(auth, 'coding'),
    enabled: ready,
  });
  const alreadyCompleted = !!myStatus[examId]?.completed && !grant;
  // The exam window has closed and no faculty grant reopens it
  const windowOver = !grant && !!exam?.endTime && Date.now() > new Date(exam.endTime).getTime();
  // A faculty-granted re-attempt window replaces the exam end time
  const closesAt = grant?.availableUntil || exam?.endTime || '';

  const [currentProblemIndex, setCurrentProblemIndex] = useState(0);
  const [language, setLanguage] = useState<ProgrammingLanguage>('python');
  const [codeByProblem, setCodeByProblem] = useState<Record<string, string>>({});
  const [output, setOutput] = useState('');
  const [timeLeft, setTimeLeft] = useState(0);
  const [activeTab, setActiveTab] = useState('problem');
  const [ended, setEnded] = useState<null | 'finished' | 'terminated' | 'time'>(null);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const submittedProblems = useRef<Set<string>>(new Set());
  const codeRef = useRef<Record<string, string>>({});
  const endingRef = useRef(false);
  const examActiveRef = useRef(false);
  const endExamRef = useRef<(reason: 'finished' | 'terminated' | 'time') => void>(() => {});

  // Results load once the exam is over for this student (ended here, completed earlier, or window closed)
  const { data: mySubs = [], isLoading: subsLoading } = useQuery({
    queryKey: ['myCodeSubmissions', examId],
    queryFn: () => getMyCodeSubmissionsAction(auth, examId),
    enabled: ready && (alreadyCompleted || windowOver || !!ended),
  });

  const currentProblem = exam?.problems[currentProblemIndex];
  const currentCode = currentProblem ? (codeByProblem[currentProblem.id] || DEFAULT_CODE_TEMPLATES[language]) : '';

  // Timer
  useEffect(() => {
    if (exam && closesAt) {
      const endTime = new Date(closesAt).getTime();
      const updateTimer = () => {
        const remaining = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
        setTimeLeft(remaining);
        if (remaining <= 0 && examActiveRef.current) endExamRef.current('time');
      };
      updateTimer();
      const interval = setInterval(updateTimer, 1000);
      return () => clearInterval(interval);
    }
  }, [exam, closesAt]);

  // Init code templates
  useEffect(() => {
    if (exam && Object.keys(codeByProblem).length === 0) {
      const initial: Record<string, string> = {};
      exam.problems.forEach(p => { initial[p.id] = DEFAULT_CODE_TEMPLATES[language]; });
      setCodeByProblem(initial);
    }
  }, [exam, language]);

  // Default to a language the faculty allowed for this exam
  useEffect(() => {
    if (exam?.allowedLanguages.length && !exam.allowedLanguages.includes(language)) {
      setLanguage(exam.allowedLanguages[0]);
    }
  }, [exam]); // eslint-disable-line react-hooks/exhaustive-deps

  const codeStorageKey = `eduverse_code_${examId}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(codeStorageKey) || 'null');
      if (saved && typeof saved === 'object') setCodeByProblem(prev => ({ ...prev, ...saved }));
    } catch { /* ignore */ }
  }, [codeStorageKey]);
  useEffect(() => {
    codeRef.current = codeByProblem;
    if (Object.keys(codeByProblem).length) sessionStorage.setItem(codeStorageKey, JSON.stringify(codeByProblem));
  }, [codeByProblem, codeStorageKey]);

  const handleCodeChange = useCallback((value: string | undefined) => {
    if (currentProblem && value !== undefined && !ended) {
      setCodeByProblem(prev => ({ ...prev, [currentProblem.id]: value }));
    }
  }, [currentProblem, ended]);

  const [useCustomInput, setUseCustomInput] = useState(false);
  const [customInput, setCustomInput] = useState('');

  const runMutation = useMutation({
    mutationFn: () => runCodeAction(auth, {
      examId,
      problemId: currentProblem!.id,
      language,
      code: currentCode,
      customInput: useCustomInput ? customInput : undefined,
    }),
    onMutate: () => setOutput('⏳ Running your program…'),
    onSuccess: (result) => {
      setActiveTab('output');
      if (!result.success) { setOutput(`❌ ${result.error}`); return; }
      const { compileError, cases } = result.data;
      if (compileError) { setOutput(`❌ Compilation error\n${'─'.repeat(40)}\n${compileError}`); return; }
      const label = (v: string) => (v === 'ran' ? 'Finished' : getVerdictLabel(v));
      setOutput(cases.map(c => [
        `${c.passed === undefined ? '▶' : c.passed ? '✅' : '❌'} ${c.label} — ${label(c.verdict)} (${c.timeMs} ms)`,
        c.input ? `Input:\n${c.input}` : '',
        `Your output:\n${c.actualOutput || '(no output)'}`,
        c.expectedOutput !== undefined && !c.passed ? `Expected:\n${c.expectedOutput}` : '',
        c.stderr ? `Errors:\n${c.stderr}` : '',
      ].filter(Boolean).join('\n')).join(`\n${'─'.repeat(40)}\n`));
    },
    onError: () => setOutput('❌ Could not run your code. Please try again.'),
  });

  const submitMutation = useMutation({
    mutationFn: () => submitCodeAction(auth, {
      examId,
      problemId: currentProblem!.id,
      language,
      code: currentCode,
    }),
    onSuccess: (result) => {
      if (result.success) {
        const { verdict, score, maxScore, testCaseResults } = result.data;
        const passed = testCaseResults.filter(r => r.passed).length;
        const total = testCaseResults.length;
        setOutput(
          `📊 Submission Result\n${'═'.repeat(40)}\n` +
          `Verdict: ${getVerdictLabel(verdict)}\n` +
          `Score: ${score}/${maxScore}\n` +
          `Test Cases: ${passed}/${total} passed\n\n` +
          testCaseResults.map((tc, i) => 
            `${tc.passed ? '✅' : '❌'} Test Case ${i + 1}${tc.isHidden ? ' (Hidden)' : ''}: ${getVerdictLabel(tc.verdict)}`
          ).join('\n')
        );
        setActiveTab('output');
        submittedProblems.current.add(result.data.problemId);
        toast.success(`Submitted! Score: ${score}/${maxScore}`);
      } else {
        setOutput(`❌ Submission failed:\n${result.error}`);
        setActiveTab('output');
        toast.error(result.error);
      }
    },
    onError: () => toast.error('Submission failed. Please try again.'),
  });

  // Fullscreen exam mode: 3 warnings, then the exam ends and code is auto-submitted
  const examMode = useExamMode({ kind: 'coding', examId, onTerminate: () => endExamRef.current('terminated') });
  examActiveRef.current = examMode.active;

  // Submits every problem whose code was changed but not yet submitted
  const autoSubmitAll = async () => {
    if (!exam) return 0;
    let n = 0;
    for (const p of exam.problems) {
      const code = codeRef.current[p.id];
      const changed = !!code && !!code.trim() && !Object.values(DEFAULT_CODE_TEMPLATES).includes(code);
      if (!changed || submittedProblems.current.has(p.id)) continue;
      const res = await submitCodeAction(auth, { examId, problemId: p.id, language, code });
      if (res.success) { submittedProblems.current.add(p.id); n++; }
    }
    return n;
  };

  const endExam = async (reason: 'finished' | 'terminated' | 'time') => {
    if (endingRef.current) return;
    endingRef.current = true;
    setFinishing(true);
    const n = await autoSubmitAll();
    await finishExamSessionAction(auth, 'coding', examId);
    sessionStorage.removeItem(codeStorageKey);
    setFinishing(false);
    setConfirmFinish(false);
    setEnded(reason);
    await examMode.finish();
    if (reason === 'time') toast.info(n ? `Time is up. ${n} unsubmitted solution(s) were submitted automatically.` : 'Time is up. Your exam has ended.');
    if (reason === 'finished') toast.success(n ? `Exam finished. ${n} solution(s) submitted.` : 'Exam finished.');
  };
  endExamRef.current = endExam;

  if (isLoading || !exam || !currentProblem) {
    return (
      <div className="flex items-center justify-center h-[80vh]">
        <div className="text-center">
          <Code2 className="w-12 h-12 mx-auto text-primary animate-pulse mb-4" />
          <p className="text-muted-foreground">Loading exam...</p>
        </div>
      </div>
    );
  }

  if (ended) {
    const note = ended === 'terminated'
      ? 'Your exam was ended because you left exam mode too many times. Your latest code was submitted automatically.'
      : ended === 'time' ? 'Time is up. Your latest code was submitted automatically.'
      : 'You have finished this exam. Your submissions have been recorded.';
    return <CodingResults exam={exam} submissions={mySubs} loading={subsLoading} note={note} ended={ended === 'terminated'} />;
  }

  if (!examMode.active && (statusLoading || grantsLoading)) {
    return <div className="flex items-center justify-center h-[60vh] text-sm text-muted-foreground">Loading…</div>;
  }

  if (!examMode.active && (alreadyCompleted || windowOver)) {
    const terminated = !!myStatus[examId]?.terminated;
    const note = terminated ? 'This exam was ended because exam mode was left too many times.'
      : alreadyCompleted ? 'You have completed this exam.'
      : `This exam closed on ${formatWhen(exam.endTime)}.`;
    return <CodingResults exam={exam} submissions={mySubs} loading={subsLoading} note={note} ended={terminated} />;
  }

  if (!examMode.active) {
    const notStarted = !grant && !!exam.startTime && Date.now() < new Date(exam.startTime).getTime();
    const over = !grant && !!exam.endTime && Date.now() > new Date(exam.endTime).getTime();
    return (
      <Card className="max-w-xl mx-auto mt-6 border border-border/70">
        <CardHeader>
          <CardTitle>{exam.title}</CardTitle>
          <p className="text-xs text-muted-foreground">{exam.courseCode} • {exam.courseName} • {exam.problems.length} problems • {exam.totalPoints} points</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="text-xs text-muted-foreground space-y-0.5">
            <p>Window: {formatWhen(exam.startTime)} → {formatWhen(exam.endTime)}</p>
            <p>Languages: {exam.allowedLanguages.join(', ')}</p>
          </div>
          {grant && (
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-xs text-sky-700 dark:text-sky-400">
              Your faculty has allowed you to attempt this exam until <strong>{formatWhen(grant.availableUntil)}</strong>.{grant.reason ? ` Reason: ${grant.reason}` : ''}
            </div>
          )}
          <ExamModeRules />
          {notStarted ? (
            <Button className="w-full" disabled>Opens {formatWhen(exam.startTime)}</Button>
          ) : over ? (
            <Button className="w-full" disabled>This exam has ended</Button>
          ) : (
            <Button className="w-full" onClick={() => examMode.start()} disabled={examMode.starting}>
              {examMode.starting ? 'Starting…' : examMode.session ? 'Resume Exam in Exam Mode' : 'Start Exam in Exam Mode'}
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  const timerUrgent = timeLeft < 300;

  return (
    <ExamModeShell exam={examMode} title={exam.title}>
    <div className="flex flex-col h-full">
      {/* Exam Header Bar */}
      <div className="flex items-center justify-between px-4 py-2 bg-card border border-border rounded-lg mb-3">
        <div className="flex items-center gap-4">
          <h2 className="font-semibold text-sm">{exam.title}</h2>
          <Separator orientation="vertical" className="h-5" />
          <div className="flex items-center gap-1">
            {exam.problems.map((p, i) => (
              <button
                key={p.id}
                onClick={() => setCurrentProblemIndex(i)}
                className={`w-8 h-8 rounded-lg text-xs font-medium transition-all ${
                  i === currentProblemIndex
                    ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/25'
                    : 'bg-muted hover:bg-muted/80'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {/* Language Selector */}
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as ProgrammingLanguage)}
            className="h-8 px-2 rounded-md border border-border bg-background text-sm"
          >
            {exam.allowedLanguages.map(lang => {
              const l = PROGRAMMING_LANGUAGES.find(pl => pl.value === lang);
              return <option key={lang} value={lang}>{l?.label || lang}</option>;
            })}
          </select>

          {/* Timer */}
          <div className={`flex items-center gap-1.5 px-3 py-1 rounded-lg font-mono text-sm font-bold ${
            timerUrgent ? 'bg-destructive/15 text-destructive animate-pulse' : 'bg-muted'
          }`}>
            <Timer className="w-4 h-4" />
            {formatCountdown(timeLeft)}
          </div>

          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setConfirmFinish(true)}>
            Finish Exam
          </Button>
        </div>
      </div>

      {/* Main Content: 3-Pane Layout */}
      <div className="flex-1 grid grid-cols-12 gap-3 min-h-0">
        {/* Left Pane: Problem Statement */}
        <div className="col-span-4 flex flex-col border border-border rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 bg-card border-b border-border">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" />
              <span className="text-sm font-medium">{currentProblem.title}</span>
            </div>
            <Badge variant={
              currentProblem.difficulty === 'easy' ? 'success' :
              currentProblem.difficulty === 'medium' ? 'warning' : 'destructive'
            } className="text-[10px]">
              {currentProblem.difficulty}
            </Badge>
          </div>
          <div className="flex-1 overflow-y-auto p-4 text-sm space-y-4 bg-background">
            {/* Problem Statement rendered as formatted text */}
            <div className="prose prose-sm dark:prose-invert max-w-none">
              {currentProblem.statement.split('\n').map((line, i) => {
                if (line.startsWith('## ')) return <h2 key={i} className="text-base font-bold mt-4 mb-2">{line.replace('## ', '')}</h2>;
                if (line.startsWith('### ')) return <h3 key={i} className="text-sm font-semibold mt-3 mb-1">{line.replace('### ', '')}</h3>;
                if (line.startsWith('```')) return null;
                if (line.startsWith('Input:') || line.startsWith('Output:')) return <p key={i} className="font-mono text-xs bg-muted px-2 py-1 rounded">{line}</p>;
                return line ? <p key={i}>{line}</p> : <br key={i} />;
              })}
            </div>

            <Separator />

            <div>
              <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1">Input Format</h4>
              <p className="text-xs whitespace-pre-wrap font-mono bg-muted/50 p-2 rounded">{currentProblem.inputFormat}</p>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1">Output Format</h4>
              <p className="text-xs whitespace-pre-wrap font-mono bg-muted/50 p-2 rounded">{currentProblem.outputFormat}</p>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-1">Constraints</h4>
              <p className="text-xs whitespace-pre-wrap font-mono bg-muted/50 p-2 rounded">{currentProblem.constraints}</p>
            </div>

            <Separator />

            <div>
              <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-2">Sample Test Cases</h4>
              {currentProblem.sampleTestCases.map((tc, i) => (
                <div key={tc.id} className="mb-3 border border-border rounded-lg overflow-hidden">
                  <div className="bg-muted/50 px-3 py-1 text-[10px] font-medium">Sample {i + 1}</div>
                  <div className="grid grid-cols-2 divide-x divide-border">
                    <div className="p-2">
                      <p className="text-[10px] text-muted-foreground mb-1">Input</p>
                      <pre className="text-xs font-mono">{tc.input}</pre>
                    </div>
                    <div className="p-2">
                      <p className="text-[10px] text-muted-foreground mb-1">Output</p>
                      <pre className="text-xs font-mono">{tc.expectedOutput}</pre>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="text-xs text-muted-foreground">
              ⏱️ Time Limit: {currentProblem.timeLimit}s • 💾 Memory: {currentProblem.memoryLimit}MB • 🏆 Points: {currentProblem.maxPoints}
            </div>
          </div>

          {/* Problem Navigation */}
          <div className="flex items-center justify-between px-4 py-2 bg-card border-t border-border">
            <Button
              variant="ghost" size="sm"
              disabled={currentProblemIndex === 0}
              onClick={() => setCurrentProblemIndex(i => i - 1)}
            >
              <ChevronLeft className="w-4 h-4 mr-1" />
              Prev
            </Button>
            <span className="text-xs text-muted-foreground">
              {currentProblemIndex + 1} / {exam.problems.length}
            </span>
            <Button
              variant="ghost" size="sm"
              disabled={currentProblemIndex === exam.problems.length - 1}
              onClick={() => setCurrentProblemIndex(i => i + 1)}
            >
              Next
              <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          </div>
        </div>

        {/* Middle + Right: Editor + Output */}
        <div className="col-span-8 flex flex-col gap-3 min-h-0">
          {/* Code Editor */}
          <div className="flex-1 border border-border rounded-lg overflow-hidden flex flex-col min-h-0">
            <div className="flex items-center justify-between px-4 py-2 bg-card border-b border-border">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-primary" />
                <span className="text-sm font-medium">Code Editor</span>
                <Badge variant="outline" className="text-[10px]">
                  {PROGRAMMING_LANGUAGES.find(l => l.value === language)?.label}
                </Badge>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm" variant="outline"
                  onClick={() => runMutation.mutate()}
                  disabled={runMutation.isPending}
                >
                  {runMutation.isPending ? (
                    <div className="w-3.5 h-3.5 border-2 border-current/30 border-t-current rounded-full animate-spin mr-1.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Run
                </Button>
                <Button
                  size="sm" variant="glow"
                  onClick={() => submitMutation.mutate()}
                  disabled={submitMutation.isPending}
                >
                  {submitMutation.isPending ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin mr-1.5" />
                  ) : (
                    <Send className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Submit
                </Button>
              </div>
            </div>
            <div className="flex-1 min-h-0 select-text" {...{ [CLIPBOARD_ZONE_ATTR]: 'allow' }}>
              <MonacoEditor
                height="100%"
                language={PROGRAMMING_LANGUAGES.find(l => l.value === language)?.monacoId || 'python'}
                value={currentCode}
                onChange={handleCodeChange}
                theme="vs-dark"
                options={{
                  minimap: { enabled: false },
                  fontSize: 14,
                  fontFamily: "'JetBrains Mono', monospace",
                  padding: { top: 12 },
                  scrollBeyondLastLine: false,
                  wordWrap: 'on',
                  automaticLayout: true,
                  tabSize: 4,
                  lineNumbers: 'on',
                  renderLineHighlight: 'gutter',
                  bracketPairColorization: { enabled: true },
                  // Exam mode: no context menu, drag-and-drop or drop-into-editor
                  contextmenu: false,
                  dragAndDrop: false,
                  dropIntoEditor: { enabled: false },
                  emptySelectionClipboard: false,
                }}
              />
            </div>
          </div>

          {/* Output Console */}
          <div className={`${useCustomInput ? 'h-72' : 'h-56'} border border-border rounded-lg overflow-hidden flex flex-col`}>
            <div className="flex items-center px-4 py-2 bg-card border-b border-border gap-3">
              <Terminal className="w-4 h-4 text-primary" />
              <span className="text-sm font-medium">Console</span>
              <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                <input type="checkbox" checked={useCustomInput} onChange={(e) => setUseCustomInput(e.target.checked)} className="accent-primary" />
                Run with custom input
              </label>
            </div>
            {useCustomInput && (
              <div className="border-b border-border bg-card px-3 py-2 select-text" {...{ [CLIPBOARD_ZONE_ATTR]: 'allow' }}>
                <textarea
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  rows={3}
                  placeholder="Type the input (stdin) for your program…"
                  className="w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs resize-y"
                />
              </div>
            )}
            <div className="flex-1 overflow-y-auto p-3 bg-[#1e1e1e] font-mono text-sm text-emerald-400">
              {output ? (
                <pre className="whitespace-pre-wrap">{output}</pre>
              ) : (
                <p className="text-white/30">Run tests your code against the sample cases (or your custom input). Submit grades it against all test cases.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>

    <Dialog open={confirmFinish} onOpenChange={(o) => { if (!finishing) setConfirmFinish(o); }}>
      <DialogContent className="sm:max-w-md z-[130]" overlayClassName="z-[125]">
        <DialogHeader>
          <DialogTitle>Finish exam?</DialogTitle>
          <DialogDescription>
            Any problem you edited but didn&apos;t submit will be submitted now. You can&apos;t return to the exam after finishing.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={() => setConfirmFinish(false)} disabled={finishing}>Keep working</Button>
          <Button size="sm" onClick={() => endExam('finished')} disabled={finishing}>{finishing ? 'Submitting…' : 'Finish Exam'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </ExamModeShell>
  );
}
