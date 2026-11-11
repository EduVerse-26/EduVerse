'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { TrendingUp, TrendingDown, Minus, BarChart3, BookOpen, Activity, CheckCircle2 } from 'lucide-react';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useServerAuth } from '@/lib/use-server-auth';
import { getStudentPerformanceAction } from '@/lib/performance-actions';

const tooltipStyle = {
  backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', borderRadius: '12px',
  boxShadow: '0 4px 12px rgba(0,0,0,0.08)', fontSize: '12px', color: 'hsl(var(--foreground))',
};
const cell = (v: number | null) => (v === null ? <span className="text-muted-foreground/50">—</span> : `${v}%`);

function EmptyChart({ text }: { text: string }) {
  return <div className="h-[260px] flex items-center justify-center text-xs text-muted-foreground text-center px-6">{text}</div>;
}

export default function StudentPerformancePage() {
  const { auth, ready } = useServerAuth();
  const { data: result, isLoading } = useQuery({ queryKey: ['studentPerformance'], queryFn: () => getStudentPerformanceAction(auth), enabled: ready });
  const perf = result?.success ? result.data : null;
  const loading = isLoading || !ready;

  const trendIcon = perf?.trend === 'improving' ? <TrendingUp className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
    : perf?.trend === 'declining' ? <TrendingDown className="w-5 h-5 text-rose-600 dark:text-rose-400" />
    : <Minus className="w-5 h-5 text-amber-600 dark:text-amber-400" />;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">Academic Performance</h2>
        <p className="text-xs text-muted-foreground mt-0.5">Your attendance and graded work across assignments, quizzes, coding exams and internal marks</p>
      </div>

      {result && !result.success && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">{result.error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="stat-card">
          <CardContent className="p-0 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Overall Attendance</span>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center"><CheckCircle2 className="w-4 h-4" /></div>
            </div>
            {loading ? <Skeleton className="h-9 w-20" /> : <p className="text-3xl font-bold tracking-tight text-foreground">{perf?.overallAttendance ?? '—'}{perf?.overallAttendance !== null && perf?.overallAttendance !== undefined ? '%' : ''}</p>}
            <div className="pt-2 border-t border-border/50 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Minimum requirement: 75%</span>
              {perf?.overallAttendance !== null && perf?.overallAttendance !== undefined && (
                <Badge variant={perf.overallAttendance >= 75 ? 'success' : 'destructive'} className="text-[10px]">{perf.overallAttendance >= 75 ? 'Qualified' : 'Shortage'}</Badge>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="stat-card">
          <CardContent className="p-0 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Average Score</span>
              <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center"><BarChart3 className="w-4 h-4" /></div>
            </div>
            {loading ? <Skeleton className="h-9 w-20" /> : <p className="text-3xl font-bold tracking-tight text-foreground">{perf?.overallScore ?? '—'}{perf?.overallScore !== null && perf?.overallScore !== undefined ? '%' : ''}</p>}
            <div className="pt-2 border-t border-border/50">
              <span className="text-xs text-muted-foreground">{perf?.gradedItems ? `From ${perf.gradedItems} graded item${perf.gradedItems === 1 ? '' : 's'}` : 'Nothing graded yet'}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="stat-card">
          <CardContent className="p-0 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Trend</span>
              <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center"><Activity className="w-4 h-4" /></div>
            </div>
            <div className="flex items-center gap-2">{trendIcon}<p className="text-2xl font-bold tracking-tight capitalize text-foreground">{perf?.trend || 'stable'}</p></div>
            <div className="pt-2 border-t border-border/50">
              <span className="text-xs text-muted-foreground">Your last 3 results compared with earlier ones</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border border-border/70 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground"><BarChart3 className="w-4 h-4 text-primary" /> Monthly Attendance (%)</CardTitle>
          </CardHeader>
          <CardContent>
            {!perf?.attendanceTrend.length ? <EmptyChart text="No attendance posted yet." /> : (
              <div className="h-[260px] w-full pt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perf.attendanceTrend} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.6} />
                    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <YAxis axisLine={false} tickLine={false} domain={[0, 100]} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <Tooltip cursor={{ fill: 'hsl(var(--muted)/0.4)' }} contentStyle={tooltipStyle} />
                    <Bar dataKey="percentage" name="Attendance %" fill="#3B82F6" radius={[6, 6, 0, 0]} maxBarSize={42} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border border-border/70 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground"><TrendingUp className="w-4 h-4 text-primary" /> Monthly Average Score (%)</CardTitle>
          </CardHeader>
          <CardContent>
            {!perf?.marksTrend.length ? <EmptyChart text="Scores appear here as your assignments, quizzes and coding exams are graded." /> : (
              <div className="h-[260px] w-full pt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={perf.marksTrend} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.6} />
                    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <YAxis axisLine={false} tickLine={false} domain={[0, 100]} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Line type="monotone" dataKey="percentage" name="Score %" stroke="#2563EB" strokeWidth={2.5}
                      dot={{ r: 4, fill: 'hsl(var(--background))', stroke: '#2563EB', strokeWidth: 2 }} activeDot={{ r: 6, fill: '#2563EB' }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="border border-border/70 shadow-xs">
        <CardHeader className="pb-4">
          <CardTitle className="text-base flex items-center gap-2"><BookOpen className="w-4 h-4 text-primary" /> Subject-wise Breakdown</CardTitle>
          <p className="text-xs text-muted-foreground">Averages per course; &ldquo;—&rdquo; means nothing graded or posted yet</p>
        </CardHeader>
        <CardContent>
          {!perf?.subjects.length ? (
            <p className="text-sm text-muted-foreground text-center py-8">Nothing to show yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border/70">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border/70 bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <th className="text-left py-3 px-4">Subject</th>
                    <th className="text-center py-3 px-4">Attendance</th>
                    <th className="text-center py-3 px-4">Assignments</th>
                    <th className="text-center py-3 px-4">Quizzes</th>
                    <th className="text-center py-3 px-4">Coding</th>
                    <th className="text-center py-3 px-4">Internal (50)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {perf.subjects.map((s) => (
                    <tr key={s.courseKey} className="hover:bg-muted/20 transition-colors">
                      <td className="py-3 px-4 font-medium text-foreground">
                        {s.courseName}{s.courseCode && <span className="ml-1.5 text-[10px] text-muted-foreground font-mono">{s.courseCode}</span>}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {s.attendance === null ? <span className="text-muted-foreground/50">—</span>
                          : <Badge variant={s.attendance >= 75 ? 'success' : 'destructive'} className="text-xs">{s.attendance}%</Badge>}
                      </td>
                      <td className="py-3 px-4 text-center text-muted-foreground font-mono text-xs">{cell(s.assignmentAvg)}</td>
                      <td className="py-3 px-4 text-center text-muted-foreground font-mono text-xs">{cell(s.quizAvg)}</td>
                      <td className="py-3 px-4 text-center text-muted-foreground font-mono text-xs">{cell(s.codingAvg)}</td>
                      <td className="py-3 px-4 text-center font-semibold text-foreground font-mono text-xs">{s.internal === null ? <span className="text-muted-foreground/50">—</span> : s.internal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
