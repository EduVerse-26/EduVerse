'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ClipboardCheck, History } from 'lucide-react';
import { useServerAuth } from '@/lib/use-server-auth';
import { getStudentDashboardAction } from '@/lib/dashboard-actions';
import { formatMinutes, toMinutes } from '@/lib/attendance-rules';

const statusOf = (pct: number) => (pct >= 75 ? 'safe' : pct >= 65 ? 'warning' : 'critical') as 'safe' | 'warning' | 'critical';

/** Classes needed in a row to reach 75%, or classes that can be missed while staying at 75%. */
function guidance(present: number, held: number) {
  if (!held) return '';
  if (present / held >= 0.75) {
    const canMiss = Math.floor(present / 0.75 - held);
    return canMiss > 0 ? `You can miss ${canMiss} more class${canMiss === 1 ? '' : 'es'} and stay at 75%` : 'Attend the next class to stay above 75%';
  }
  const need = Math.ceil((0.75 * held - present) / 0.25);
  return `Attend the next ${need} class${need === 1 ? '' : 'es'} in a row to reach 75%`;
}

export default function StudentAttendancePage() {
  const { auth, ready } = useServerAuth();
  const { data: result, isLoading } = useQuery({ queryKey: ['studentDashboard'], queryFn: () => getStudentDashboardAction(auth), enabled: ready });
  const a = result?.success ? result.data.attendance : null;
  const overall = a?.overall ?? 0;
  const overallStatus = statusOf(overall);
  const loading = isLoading || !ready;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">Attendance Overview</h2>
        <p className="text-xs text-muted-foreground mt-0.5">Attendance posted by your faculty, by course and by date</p>
      </div>

      {result && !result.success && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">{result.error}</p>}

      <Card className="border border-border/70 bg-card rounded-2xl shadow-xs">
        <CardContent className="p-6 md:p-8">
          {loading ? <Skeleton className="h-24 w-full" /> : !a?.held ? (
            <div className="text-center py-6">
              <ClipboardCheck className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm font-semibold">No attendance posted yet</p>
              <p className="text-xs text-muted-foreground mt-1">It appears here as soon as your faculty post attendance for your classes.</p>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="space-y-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Overall Attendance</span>
                <p className="text-4xl font-bold tracking-tight text-foreground">{overall}%</p>
                <p className="text-xs text-muted-foreground">{a.present} of {a.held} classes attended • {guidance(a.present, a.held)}</p>
                <div className="flex items-center gap-2 pt-1">
                  <Badge variant={overallStatus === 'safe' ? 'success' : overallStatus === 'warning' ? 'warning' : 'destructive'} className="text-xs">
                    {overallStatus === 'safe' ? 'Eligible for exams' : overallStatus === 'warning' ? 'Warning: low attendance' : 'Critical shortage'}
                  </Badge>
                  <span className="text-xs text-muted-foreground">• Required: 75%</span>
                </div>
              </div>
              <div className="w-24 h-24 rounded-full flex items-center justify-center relative shrink-0">
                <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 96 96">
                  <circle cx="48" cy="48" r="44" fill="none" stroke="currentColor" strokeWidth="6" className="text-muted/40" />
                  <circle cx="48" cy="48" r="44" fill="none" stroke="currentColor" strokeWidth="6" strokeDasharray={`${overall * 2.76} 276`} strokeLinecap="round"
                    className={overallStatus === 'safe' ? 'text-emerald-500' : overallStatus === 'warning' ? 'text-amber-500' : 'text-rose-500'} />
                </svg>
                <span className="text-lg font-bold text-foreground">{overall}%</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {!!a?.courses.length && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Courses ({a.courses.length})</span>
            <span className="text-xs text-muted-foreground">Min. 75% per course</span>
          </div>
          {a.courses.map((c) => {
            const st = statusOf(c.percentage);
            return (
              <Card key={c.key} className="border border-border/70 shadow-xs">
                <CardContent className="p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1.5">
                        <h3 className="font-semibold text-sm text-foreground truncate">{c.courseName}</h3>
                        {c.courseCode && <Badge variant="outline" className="text-[10px] shrink-0">{c.courseCode}</Badge>}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground mb-3">
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">✓ {c.present} Present</span>
                        <span className="text-rose-600 dark:text-rose-400 font-medium">✕ {c.held - c.present} Absent</span>
                        <span>• {c.held} class{c.held === 1 ? '' : 'es'}</span>
                        <span>• {guidance(c.present, c.held)}</span>
                      </div>
                      <div className="w-full bg-muted/80 rounded-full h-2 max-w-md overflow-hidden">
                        <div className={`h-full rounded-full ${st === 'safe' ? 'bg-emerald-500' : st === 'warning' ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${c.percentage}%` }} />
                      </div>
                    </div>
                    <p className={`text-2xl font-bold tracking-tight shrink-0 ${st === 'safe' ? 'text-emerald-600 dark:text-emerald-400' : st === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>{c.percentage}%</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {!!a?.history.length && (
        <Card className="border border-border/70 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2"><History className="w-4 h-4 text-primary" /> Date-wise History</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="divide-y divide-border/60">
              {a.history.map((h, i) => (
                <div key={i} className="flex items-center justify-between py-2.5 gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{h.courseCode ? `${h.courseCode} • ` : ''}{h.courseName}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(`${h.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} • {formatMinutes(toMinutes(h.startTime))}
                      {h.postedBy ? ` • by ${h.postedBy}` : ''}
                    </p>
                  </div>
                  <Badge variant={h.present ? 'success' : 'destructive'} className="text-[10px] shrink-0">{h.present ? 'Present' : 'Absent'}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
