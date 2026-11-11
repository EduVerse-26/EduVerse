'use client';

import Link from 'next/link';
import type { CodeSubmission, CodingExam } from '@eduverse/types';
import { getVerdictLabel } from '@eduverse/utils';
import { AlertTriangle, CheckCircle2, Clock, Lock, Trophy } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatWhen } from './shared';

/** A student's results for a coding exam: best submission per problem and the total. */
export function CodingResults({
  exam, submissions, loading, note, ended,
}: {
  exam: CodingExam;
  submissions: CodeSubmission[];
  loading?: boolean;
  note: string;
  /** True when the exam was ended for violations. */
  ended?: boolean;
}) {
  const rows = exam.problems.map((problem, index) => {
    const subs = submissions.filter(s => s.problemId === problem.id);
    // Submissions arrive newest first, so a tie keeps the latest one
    const best = subs.reduce<CodeSubmission | null>((b, s) => (!b || s.score > b.score ? s : b), null);
    return { problem, index, best, count: subs.length };
  });
  const total = rows.reduce((sum, r) => sum + (r.best?.score || 0), 0);
  const max = exam.totalPoints || rows.reduce((sum, r) => sum + r.problem.maxPoints, 0);
  const percent = max ? Math.round((total / max) * 100) : 0;

  return (
    <div className="max-w-3xl mx-auto mt-6 space-y-4">
      <Card className="border border-border/70">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                {ended ? <AlertTriangle className="w-5 h-5 text-destructive shrink-0" /> : <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />}
                <span className="truncate">{exam.title}</span>
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">{exam.courseCode} • {exam.courseName}</p>
              <p className="text-xs text-muted-foreground mt-1">{note}</p>
            </div>
            {!loading && (
              <div className="flex items-center gap-2 shrink-0">
                <Trophy className="w-7 h-7 text-amber-500" />
                <div className="text-right">
                  <p className="text-2xl font-bold tabular-nums leading-none">{total}/{max}</p>
                  <p className="text-xs text-muted-foreground mt-1">{percent}%</p>
                </div>
              </div>
            )}
          </div>
        </CardHeader>
      </Card>

      {loading ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : (
        rows.map(({ problem, index, best, count }) => {
          const passed = best?.testCaseResults.filter(t => t.passed).length ?? 0;
          const tests = best?.testCaseResults.length ?? 0;
          return (
            <Card key={problem.id} className="border border-border/70">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold flex-1 min-w-0 truncate">P{index + 1}. {problem.title}</h3>
                  {best ? (
                    <>
                      <Badge variant={best.verdict === 'accepted' ? 'success' : best.score > 0 ? 'warning' : 'destructive'} className="text-[10px]">
                        {getVerdictLabel(best.verdict)}
                      </Badge>
                      <span className="text-sm font-semibold tabular-nums">{best.score}/{best.maxScore}</span>
                    </>
                  ) : (
                    <Badge variant="secondary" className="text-[10px]">Not submitted</Badge>
                  )}
                </div>

                {best ? (
                  <>
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                      <Clock className="w-3 h-3" /> {formatWhen(best.submittedAt)} • <span className="font-mono uppercase">{best.language}</span>
                      • {passed}/{tests} tests passed • {count} submission{count === 1 ? '' : 's'}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {best.testCaseResults.map((t, i) => (
                        <span
                          key={`${t.testCaseId}-${i}`}
                          title={getVerdictLabel(t.verdict)}
                          className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md border ${t.passed ? 'border-emerald-500/30 text-emerald-700 dark:text-emerald-400' : 'border-destructive/30 text-destructive'}`}
                        >
                          {t.isHidden && <Lock className="w-2.5 h-2.5" />}Test {i + 1}
                        </span>
                      ))}
                    </div>
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">View submitted code</summary>
                      <pre className="mt-2 bg-muted/40 rounded-lg p-3 overflow-x-auto max-h-72 font-mono text-[11px]">{best.code}</pre>
                    </details>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">You did not submit a solution for this problem.</p>
                )}
              </CardContent>
            </Card>
          );
        })
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-muted-foreground">Need another attempt? Ask your faculty — they can allow a re-attempt.</p>
        <Button asChild variant="outline" size="sm"><Link href="/student/coding-exams">Back to coding exams</Link></Button>
      </div>
    </div>
  );
}
