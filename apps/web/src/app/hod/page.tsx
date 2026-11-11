'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  UserCog, GraduationCap, BookOpen, BarChart3, AlertTriangle,
  Calendar, Megaphone, ChevronRight, Award, ClipboardCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useServerAuth } from '@/lib/use-server-auth';
import { useAuth } from '@/lib/auth-context';
import { getHodDashboardAction } from '@/lib/dashboard-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';

export default function HodDashboard() {
  const { auth, ready } = useServerAuth();
  const { user } = useAuth();
  const { data: result, isLoading } = useQuery({
    queryKey: ['hodDashboard'],
    queryFn: () => getHodDashboardAction(auth),
    enabled: ready,
    refetchInterval: 60_000,
  });
  const d = result?.success ? result.data : null;
  const loading = isLoading || !ready;
  const yearsLine = d ? [1, 2, 3, 4].filter(y => d.studentsByYear[y]).map(y => `${YEAR_LABELS[y]}: ${d.studentsByYear[y]}`).join(' • ') : '';

  const stats = [
    { label: 'Department Faculty', value: d?.counts.faculty ?? 0, icon: UserCog, iconColor: 'text-blue-600 dark:text-blue-400', iconBg: 'bg-blue-500/10', sub: 'Teaching staff in your department' },
    { label: 'Students', value: d?.counts.students ?? 0, icon: GraduationCap, iconColor: 'text-emerald-600 dark:text-emerald-400', iconBg: 'bg-emerald-500/10', sub: yearsLine || 'No students yet' },
    { label: 'Courses', value: d?.counts.courses ?? 0, icon: BookOpen, iconColor: 'text-violet-600 dark:text-violet-400', iconBg: 'bg-violet-500/10', sub: d ? `${d.counts.allocatedCourses} allocated to faculty` : '' },
    { label: 'Average Attendance', value: d?.attendance.sessions ? `${d.attendance.average}%` : '—', icon: BarChart3, iconColor: 'text-amber-600 dark:text-amber-400', iconBg: 'bg-amber-500/10', sub: d?.attendance.sessions ? `From ${d.attendance.sessions} posted classes` : 'No attendance posted yet' },
  ];

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-border/70 bg-card p-6 md:p-8 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">Department Administration</span>
            {d && <span className="text-xs text-muted-foreground">• {d.department.name}</span>}
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''}</h2>
          <p className="text-sm text-muted-foreground max-w-xl">
            {d ? `${d.attendance.todayClasses} class${d.attendance.todayClasses === 1 ? '' : 'es'} on today's timetable, ${d.attendance.todayPosted} with attendance posted.` : 'Department overview.'}
          </p>
        </div>
        {d?.department.code && <Badge variant="outline" className="text-xs py-1 px-3">{d.department.code}</Badge>}
      </div>

      {result && !result.success && <p className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">{result.error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Card key={stat.label} className="stat-card">
            <CardContent className="p-0">
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{stat.label}</p>
                  {loading ? <Skeleton className="h-9 w-16 mt-1 rounded-lg" /> : <p className="text-3xl font-bold tracking-tight text-foreground">{stat.value}</p>}
                </div>
                <div className={`w-10 h-10 rounded-xl ${stat.iconBg} ${stat.iconColor} flex items-center justify-center shrink-0`}><stat.icon className="w-5 h-5" /></div>
              </div>
              <div className="mt-4 pt-3 border-t border-border/50"><span className="text-xs text-muted-foreground">{stat.sub}</span></div>
            </CardContent>
          </Card>
        ))}
      </div>

      {d && d.attendance.todayClasses > 0 && (
        <Card className="border border-border/70 shadow-xs">
          <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center"><ClipboardCheck className="w-5 h-5" /></div>
              <div>
                <p className="text-sm font-semibold">Today&apos;s attendance: {d.attendance.todayPosted} of {d.attendance.todayClasses} classes posted</p>
                <p className="text-xs text-muted-foreground">Updates every minute as faculty post attendance</p>
              </div>
            </div>
            <div className="w-full sm:w-56 bg-muted/80 rounded-full h-2 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round((d.attendance.todayPosted / d.attendance.todayClasses) * 100)}%` }} />
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border border-border/70 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-4">
            <div className="space-y-1">
              <CardTitle className="text-base flex items-center gap-2 text-foreground"><Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Top Performers</CardTitle>
              <p className="text-xs text-muted-foreground">Highest average across graded assignments, quizzes and coding exams</p>
            </div>
            <Link href="/hod/performance" className="text-xs font-medium text-primary hover:underline flex items-center gap-1">Analytics <ChevronRight className="w-3 h-3" /></Link>
          </CardHeader>
          <CardContent>
            {loading ? <Skeleton className="h-40 w-full rounded-xl" /> : !d?.top.length ? (
              <p className="text-sm text-muted-foreground text-center py-8">No graded work yet. This fills in as faculty grade assignments, quizzes and coding exams.</p>
            ) : (
              <div className="space-y-2.5">
                {d.top.map((s, i) => (
                  <div key={s.id} className="flex items-center justify-between p-3 rounded-xl border border-border/70 bg-card hover:bg-muted/20 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex items-center justify-center w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-bold font-mono shrink-0">#{i + 1}</span>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-foreground truncate">{s.name}</p>
                        <p className="text-[11px] text-muted-foreground">{s.rollNumber || '—'} • {YEAR_LABELS[s.academicYear] || ''} {s.section && `Sec ${s.section}`}</p>
                      </div>
                    </div>
                    <Badge variant="success" className="text-xs font-mono shrink-0">{s.score}%</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border border-border/70 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-4">
            <div className="space-y-1">
              <CardTitle className="text-base flex items-center gap-2 text-foreground"><AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" /> Needs Attention</CardTitle>
              <p className="text-xs text-muted-foreground">Attendance below 75% or average score below 40%</p>
            </div>
            <Badge variant={d?.atRisk.length ? 'destructive' : 'outline'} className="text-[10px]">{d?.atRisk.length ?? 0} flagged</Badge>
          </CardHeader>
          <CardContent>
            {loading ? <Skeleton className="h-40 w-full rounded-xl" /> : !d?.atRisk.length ? (
              <p className="text-sm text-muted-foreground text-center py-8">No students flagged right now.</p>
            ) : (
              <div className="space-y-2.5">
                {d.atRisk.map((s) => (
                  <div key={s.id} className="flex items-center justify-between p-3 rounded-xl border border-rose-500/20 bg-rose-500/[0.03] hover:bg-rose-500/[0.06] transition-colors gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-foreground truncate">{s.name}</p>
                        <p className="text-[11px] text-muted-foreground">{s.rollNumber || '—'} • {YEAR_LABELS[s.academicYear] || ''} {s.section && `Sec ${s.section}`}</p>
                      </div>
                    </div>
                    <Badge variant="destructive" className="text-[10px] shrink-0">{s.reason}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="border border-border/70 shadow-xs">
        <CardHeader className="pb-4">
          <CardTitle className="text-base">Department Workflows</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Faculty Directory', href: '/hod/faculty', icon: UserCog, color: 'text-blue-600 dark:text-blue-400 bg-blue-500/10' },
              { label: 'Student Directory', href: '/hod/students', icon: GraduationCap, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' },
              { label: 'Course Allocation', href: '/hod/courses', icon: BookOpen, color: 'text-violet-600 dark:text-violet-400 bg-violet-500/10' },
              { label: 'Master Timetable', href: '/hod/timetable', icon: Calendar, color: 'text-amber-600 dark:text-amber-400 bg-amber-500/10' },
              { label: 'Class Analytics', href: '/hod/performance', icon: BarChart3, color: 'text-cyan-600 dark:text-cyan-400 bg-cyan-500/10' },
              { label: 'Announcements', href: '/hod/announcements', icon: Megaphone, color: 'text-rose-600 dark:text-rose-400 bg-rose-500/10' },
            ].map((action) => (
              <Link key={action.label} href={action.href} className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl border border-border/70 bg-card hover:bg-muted/40 hover:border-border transition-all group shadow-xs text-center">
                <div className={`w-10 h-10 rounded-xl ${action.color} flex items-center justify-center shrink-0`}><action.icon className="w-5 h-5" /></div>
                <span className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">{action.label}</span>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
