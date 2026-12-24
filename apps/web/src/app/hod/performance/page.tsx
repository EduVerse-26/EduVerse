'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { TrendingUp, Users, AlertTriangle, GraduationCap, BarChart3, Table2 } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { useServerAuth } from '@/lib/use-server-auth';
import { getClassPerformanceAction } from '@/lib/performance-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';

const tooltipStyle = {
  backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--border))', borderRadius: '12px',
  boxShadow: '0 4px 12px rgba(0,0,0,0.08)', fontSize: '12px', color: 'hsl(var(--foreground))',
};
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);
/** Attendance is shown to 2 decimals. */
const attPct = (v: number | null) => (v === null ? '—' : `${v.toFixed(2)}%`);

export default function PerformancePage() {
  const { auth, ready } = useServerAuth();
  const [year, setYear] = useState<string>('all');
  const [section, setSection] = useState<string>('all');

  const { data: result, isLoading } = useQuery({
    queryKey: ['hodClassPerformance', year, section],
    queryFn: () => getClassPerformanceAction(auth, { academicYear: year === 'all' ? 'all' : Number(year), section }),
    enabled: ready,
  });
  const p = result?.success ? result.data : null;
  const sectionOptions = year === 'all' ? [...new Set(Object.values(p?.sections || {}).flat())].sort() : (p?.sections[Number(year)] || []);
  const loading = isLoading || !ready;

  const stats = [
    { label: 'Attendance', value: attPct(p?.averageAttendance ?? null), icon: Users, cls: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400', sub: 'Average across posted classes' },
    { label: 'Average Score', value: pct(p?.averageScore ?? null), icon: GraduationCap, cls: 'bg-blue-500/10 text-blue-600 dark:text-blue-400', sub: 'Assignments, quizzes & coding' },
    { label: 'Honour Students', value: String(p?.honors ?? 0), icon: TrendingUp, cls: 'bg-amber-500/10 text-amber-600 dark:text-amber-400', sub: 'Average score 85% or above' },
    { label: 'Needs Attention', value: String(p?.atRisk.length ?? 0), icon: AlertTriangle, cls: 'bg-rose-500/10 text-rose-600 dark:text-rose-400', sub: 'Attendance < 75% or score < 65%' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Class Analytics</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {p ? `${p.students} student${p.students === 1 ? '' : 's'}` : 'Students'} • attendance and graded work from real records
          </p>
        </div>
        <div className="flex gap-2">
          <Select value={year} onValueChange={(v) => { setYear(v); setSection('all'); }}>
            <SelectTrigger className="w-[140px] h-9 text-xs rounded-xl"><SelectValue placeholder="Year" /></SelectTrigger>
            <SelectContent className="rounded-xl text-xs">
              <SelectItem value="all">All years</SelectItem>
              {[1, 2, 3, 4].map(y => <SelectItem key={y} value={String(y)}>{YEAR_LABELS[y]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={section} onValueChange={setSection}>
            <SelectTrigger className="w-[130px] h-9 text-xs rounded-xl"><SelectValue placeholder="Section" /></SelectTrigger>
            <SelectContent className="rounded-xl text-xs">
              <SelectItem value="all">All sections</SelectItem>
              {sectionOptions.map(s => <SelectItem key={s} value={s}>Section {s}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {result && !result.success && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">{result.error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map(s => (
          <Card key={s.label} className="stat-card">
            <CardContent className="p-0">
              <div className="flex justify-between items-start">
                <div className="space-y-1">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{s.label}</p>
                  {loading ? <Skeleton className="h-9 w-16" /> : <p className="text-3xl font-bold tracking-tight text-foreground">{s.value}</p>}
                </div>
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${s.cls}`}><s.icon className="w-5 h-5" /></div>
              </div>
              <div className="mt-4 pt-3 border-t border-border/50 text-xs text-muted-foreground">{s.sub}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border border-border/70 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground"><BarChart3 className="w-4 h-4 text-primary" /> By Course</CardTitle>
            <p className="text-xs text-muted-foreground">Average score and attendance for each course</p>
          </CardHeader>
          <CardContent>
            {!p?.subjects.length ? (
              <div className="h-[280px] flex items-center justify-center text-xs text-muted-foreground">No graded work or attendance yet for this selection.</div>
            ) : (
              <div className="h-[280px] w-full pt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={p.subjects.map(s => ({ name: s.label, Score: s.averageScore ?? 0, Attendance: s.attendance ?? 0 }))} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.6} />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <YAxis axisLine={false} tickLine={false} domain={[0, 100]} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <Tooltip cursor={{ fill: 'hsl(var(--muted)/0.4)' }} contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Score" fill="#3B82F6" radius={[6, 6, 0, 0]} maxBarSize={32} />
                    <Bar dataKey="Attendance" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={32} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border border-border/70 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-foreground"><AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" /> Needs Attention</CardTitle>
            <p className="text-xs text-muted-foreground">Students below the attendance or score benchmark</p>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 pt-2 max-h-[290px] overflow-y-auto">
              {p?.atRisk.map(s => (
                <div key={s.id} className="flex items-center justify-between p-3.5 border border-rose-500/20 bg-rose-500/[0.03] rounded-xl gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-foreground truncate">{s.name}</p>
                    <p className="text-xs text-muted-foreground font-mono">{s.rollNumber || '—'} • {YEAR_LABELS[s.academicYear] || ''} {s.section && `Sec ${s.section}`}</p>
                  </div>
                  <Badge variant="destructive" className="text-[10px] shrink-0">{s.flagged}</Badge>
                </div>
              ))}
              {!p?.atRisk.length && <div className="py-12 text-center text-xs text-muted-foreground">No students flagged for this selection.</div>}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="border border-border/70 shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2"><Table2 className="w-4 h-4 text-primary" /> All Students</CardTitle>
        </CardHeader>
        <CardContent>
          {!p?.table.length ? <p className="text-sm text-muted-foreground text-center py-8">No students in this selection.</p> : (
            <div className="overflow-x-auto rounded-xl border border-border/70">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border/70 bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <th className="text-left py-3 px-4">Roll No.</th>
                    <th className="text-left py-3 px-4">Student</th>
                    <th className="text-left py-3 px-4">Class</th>
                    <th className="text-center py-3 px-4">Attendance</th>
                    <th className="text-center py-3 px-4">Avg. Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {p.table.map(s => (
                    <tr key={s.id} className="hover:bg-muted/20">
                      <td className="py-2.5 px-4 font-mono text-xs">{s.rollNumber || '—'}</td>
                      <td className="py-2.5 px-4 font-medium">{s.name}</td>
                      <td className="py-2.5 px-4 text-xs text-muted-foreground">{YEAR_LABELS[s.academicYear] || '—'} {s.section && `• ${s.section}`}</td>
                      <td className={`py-2.5 px-4 text-center font-mono text-xs ${s.attendance !== null && s.attendance < 75 ? 'text-rose-600 font-semibold' : ''}`}>{attPct(s.attendance)}</td>
                      <td className={`py-2.5 px-4 text-center font-mono text-xs ${s.score !== null && s.score < 65 ? 'text-rose-600 font-semibold' : ''}`}>{pct(s.score)}</td>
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
