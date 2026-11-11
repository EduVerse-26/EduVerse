'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Building2, Users, GraduationCap, UserCog, Activity, ChevronRight, PlusCircle, Settings, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useServerAuth } from '@/lib/use-server-auth';
import { useAuth } from '@/lib/auth-context';
import { getAdminDashboardAction } from '@/lib/dashboard-actions';

const ROLE_LABEL: Record<string, string> = { hod: 'HOD', faculty: 'Faculty', student: 'Student', admin: 'Admin' };

export default function AdminDashboard() {
  const { auth, ready } = useServerAuth();
  const { user } = useAuth();
  const { data: result, isLoading } = useQuery({
    queryKey: ['adminDashboard'],
    queryFn: () => getAdminDashboardAction(auth),
    enabled: ready,
  });
  const d = result?.success ? result.data : null;
  const loading = isLoading || !ready;

  const stats = [
    { label: 'Departments', value: d?.totals.departments ?? 0, icon: Building2, iconColor: 'text-blue-600 dark:text-blue-400', iconBg: 'bg-blue-500/10', sub: `${d?.departments.filter(x => !x.hodName).length ?? 0} without an HOD` },
    { label: 'Registered Users', value: d?.totals.users ?? 0, icon: Users, iconColor: 'text-indigo-600 dark:text-indigo-400', iconBg: 'bg-indigo-500/10', sub: d?.totals.inactive ? `${d.totals.inactive} inactive` : 'All accounts active' },
    { label: 'Faculty', value: d?.totals.faculty ?? 0, icon: UserCog, iconColor: 'text-emerald-600 dark:text-emerald-400', iconBg: 'bg-emerald-500/10', sub: `${d?.totals.hods ?? 0} HODs` },
    { label: 'Students', value: d?.totals.students ?? 0, icon: GraduationCap, iconColor: 'text-amber-600 dark:text-amber-400', iconBg: 'bg-amber-500/10', sub: 'Across all departments' },
  ];

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-border/70 bg-card p-6 md:p-8 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-primary">System Administration</span>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''}</h2>
          <p className="text-sm text-muted-foreground max-w-xl">
            {d ? `${d.totals.departments} departments, ${d.totals.faculty} faculty and ${d.totals.students} students on EduVerse.` : 'Institution overview.'}
          </p>
        </div>
        <Link href="/admin/departments">
          <Badge variant="default" className="text-xs py-1 px-3 cursor-pointer hover:bg-primary/90">
            <PlusCircle className="w-3.5 h-3.5 mr-1" /> Add Department
          </Badge>
        </Link>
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
                <div className={`w-10 h-10 rounded-xl ${stat.iconBg} ${stat.iconColor} flex items-center justify-center shrink-0`}>
                  <stat.icon className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-border/50">
                <span className="text-xs text-muted-foreground">{stat.sub}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border border-border/70 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-4">
            <div className="space-y-1">
              <CardTitle className="text-base flex items-center gap-2 text-foreground"><Building2 className="w-4 h-4 text-primary" /> Departments</CardTitle>
              <p className="text-xs text-muted-foreground">HOD and headcount for each department</p>
            </div>
            <Link href="/admin/departments" className="text-xs font-medium text-primary hover:underline flex items-center gap-1">Manage <ChevronRight className="w-3 h-3" /></Link>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>
            ) : !d?.departments.length ? (
              <p className="text-sm text-muted-foreground text-center py-8">No departments yet. <Link href="/admin/departments" className="text-primary hover:underline">Add one</Link>.</p>
            ) : (
              <div className="space-y-2.5">
                {d.departments.map((dept) => (
                  <div key={dept.id} className="flex items-center justify-between p-3.5 rounded-xl border border-border/70 bg-card hover:bg-muted/20 transition-colors">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-semibold text-sm text-foreground truncate">{dept.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {dept.code} • {dept.hodName ? `HOD: ${dept.hodName}` : <span className="text-amber-600 dark:text-amber-400">No HOD assigned</span>}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge variant="outline" className="text-[10px] font-mono">{dept.faculty} Faculty</Badge>
                      <Badge variant="outline" className="text-[10px] font-mono">{dept.students} Students</Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card className="border border-border/70 shadow-xs">
            <CardHeader className="flex flex-row items-center justify-between pb-4">
              <div className="space-y-1">
                <CardTitle className="text-base flex items-center gap-2"><UserPlus className="w-4 h-4 text-primary" /> Recently Added Users</CardTitle>
                <p className="text-xs text-muted-foreground">Newest accounts on the platform</p>
              </div>
              <Link href="/admin/users" className="text-xs font-medium text-primary hover:underline flex items-center gap-1">All users <ChevronRight className="w-3 h-3" /></Link>
            </CardHeader>
            <CardContent>
              {loading ? <Skeleton className="h-32 w-full rounded-xl" /> : !d?.recentUsers.length ? (
                <p className="text-sm text-muted-foreground text-center py-6">No users yet.</p>
              ) : (
                <div className="divide-y divide-border/60">
                  {d.recentUsers.map(u => (
                    <div key={u.id} className="flex items-center justify-between py-2.5 gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{u.name}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{u.departmentName || 'No department'}{u.createdAt ? ` • ${new Date(u.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}</p>
                      </div>
                      <Badge variant="outline" className="text-[10px] shrink-0">{ROLE_LABEL[u.role] || u.role}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border border-border/70 shadow-xs">
            <CardHeader className="pb-4">
              <CardTitle className="text-base flex items-center gap-2"><Activity className="w-4 h-4 text-primary" /> Administration</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: 'Departments', href: '/admin/departments', icon: Building2, color: 'text-blue-600 dark:text-blue-400 bg-blue-500/10' },
                  { label: 'HOD Allocations', href: '/admin/hod-management', icon: UserCog, color: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10' },
                  { label: 'User Directory', href: '/admin/users', icon: Users, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' },
                  { label: 'Campus Settings', href: '/admin/settings', icon: Settings, color: 'text-amber-600 dark:text-amber-400 bg-amber-500/10' },
                ].map((action) => (
                  <Link key={action.label} href={action.href} className="flex items-center gap-3 p-4 rounded-xl border border-border/70 bg-card hover:bg-muted/40 hover:border-border transition-all group shadow-xs">
                    <div className={`w-9 h-9 rounded-xl ${action.color} flex items-center justify-center shrink-0`}><action.icon className="w-4 h-4" /></div>
                    <span className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">{action.label}</span>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
