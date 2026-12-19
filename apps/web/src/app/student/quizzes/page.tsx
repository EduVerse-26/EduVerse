'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { HelpCircle, Clock, Calendar, ChevronRight, Trophy, AlertCircle, User } from 'lucide-react';
import { formatDuration } from '@eduverse/utils';
import { useServerAuth } from '@/lib/use-server-auth';
import { getStudentQuizzesPageAction } from '@/lib/student-pages-actions';
import { formatWhen, scheduleStatus } from '@/components/assessments/shared';

export default function StudentQuizzesPage() {
  const { auth, ready } = useServerAuth();
  // One request for the list, my attempts and my re-attempt grants. Cached data shows at once
  // and is refreshed in the background on every visit.
  const { data: page, isLoading } = useQuery({
    queryKey: ['quizzes', 'studentPage'],
    queryFn: () => getStudentQuizzesPageAction(auth),
    enabled: ready,
    refetchOnMount: 'always',
  });
  const data = page?.list;
  const attempts = page?.attempts || {};
  const grants = page?.grants || {};
  const quizzes = data?.success ? data.data : [];

  const order = { Open: 0, Upcoming: 1, Closed: 2 } as Record<string, number>;
  const sorted = [...quizzes].sort((a, b) => {
    const sa = attempts[a.id] ? 3 : order[scheduleStatus(a.startTime, a.endTime).label];
    const sb = attempts[b.id] ? 3 : order[scheduleStatus(b.startTime, b.endTime).label];
    return sa - sb || new Date(a.startTime || 0).getTime() - new Date(b.startTime || 0).getTime();
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Quizzes</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Quizzes for your year and section. Each quiz can be attempted once.</p>
        </div>
        <Badge variant="outline" className="text-xs self-start sm:self-auto">{quizzes.length} Quizzes</Badge>
      </div>

      {data && !data.success && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="w-4 h-4" /> {data.error}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
      ) : !sorted.length ? (
        <Card className="border border-border/70"><CardContent className="py-14 text-center">
          <HelpCircle className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <p className="text-sm font-semibold">No quizzes yet</p>
          <p className="text-xs text-muted-foreground mt-1">Quizzes your faculty publish for your section will appear here.</p>
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {sorted.map(quiz => {
            const attempt = attempts[quiz.id];
            const grant = attempt ? undefined : grants[quiz.id];
            const sched = scheduleStatus(quiz.startTime, quiz.endTime);
            return (
              <Card key={quiz.id} className="border border-border/70 hover:border-border transition-all shadow-xs">
                <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-sm">{quiz.title}</h3>
                      <Badge variant="outline" className="text-[10px] font-mono">{quiz.courseCode}</Badge>
                      {attempt
                        ? <Badge variant="success" className="text-[10px]">Completed</Badge>
                        : grant
                          ? <Badge variant="info" className="text-[10px]">Re-attempt allowed until {formatWhen(grant.availableUntil)}</Badge>
                          : <Badge variant={sched.tone} className="text-[10px]">{sched.label}</Badge>}
                    </div>
                    <div className="flex items-center gap-4 flex-wrap text-[11px] text-muted-foreground">
                      <span className="flex items-center gap-1"><User className="w-3 h-3" />{quiz.facultyName}</span>
                      <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{formatWhen(quiz.startTime)} → {formatWhen(quiz.endTime)}</span>
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{formatDuration(quiz.duration)}</span>
                      <span className="flex items-center gap-1"><HelpCircle className="w-3 h-3" />{quiz.questions.length} questions • {quiz.totalPoints} points</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {attempt && (
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        <Trophy className="w-4 h-4 text-amber-500" />{attempt.score}/{attempt.totalPoints}
                        <span className="text-xs text-muted-foreground font-normal">({attempt.percentage}%)</span>
                      </span>
                    )}
                    {attempt ? (
                      <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                        <Link href={`/student/quizzes/${quiz.id}`}>View Results</Link>
                      </Button>
                    ) : grant || sched.label === 'Open' ? (
                      <Button asChild size="sm" className="h-8 text-xs gap-1">
                        <Link href={`/student/quizzes/${quiz.id}`}>{grant ? 'Start Re-attempt' : 'Start Quiz'} <ChevronRight className="w-3.5 h-3.5" /></Link>
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="h-8 text-xs" disabled>
                        {sched.label === 'Upcoming' ? 'Not open yet' : 'Closed'}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
