'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useServerAuth } from '@/lib/use-server-auth';
import { getAttendanceClassesAction, getAttendanceRegisterAction, type AttendanceClass } from '@/lib/attendance-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';
import { formatMinutes, percent, toMinutes } from '@/lib/attendance-rules';
import { StatTile } from '@/components/assessments/shared';

const chip = (on: boolean) =>
  `h-9 px-4 rounded-full text-xs font-medium transition-all ${on ? 'bg-card text-primary shadow-raised-sm' : 'text-muted-foreground hover:text-foreground'}`;

const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: '2-digit', month: 'short' });

/** Date-wise attendance register, by year and class. */
export function ViewAttendance() {
  const { auth, ready } = useServerAuth();
  const [year, setYear] = useState<number | null>(null);
  const [selected, setSelected] = useState<AttendanceClass | null>(null);

  const { data: classesResult, isLoading } = useQuery({ queryKey: ['attendanceClasses'], queryFn: () => getAttendanceClassesAction(auth), enabled: ready });
  const classes = useMemo(() => (classesResult?.success ? classesResult.data : []), [classesResult]);
  const years = useMemo(() => [...new Set(classes.map(c => c.academicYear))].sort(), [classes]);

  useEffect(() => { if (year === null && years.length) setYear(years[0]); }, [years, year]);
  const yearClasses = classes.filter(c => c.academicYear === year);
  useEffect(() => {
    if (!selected || selected.academicYear !== year) setSelected(yearClasses[0] || null);
  }, [year, yearClasses.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data: regResult, isFetching } = useQuery({
    queryKey: ['attendanceRegister', selected?.key],
    queryFn: () => getAttendanceRegisterAction(auth, { courseId: selected!.courseId, academicYear: selected!.academicYear, section: selected!.section }),
    enabled: ready && !!selected,
  });
  const reg = regResult?.success ? regResult.data : null;

  const stats = useMemo(() => {
    if (!reg) return null;
    const perStudent = reg.students.map(s => {
      const marked = reg.sessions.filter(se => reg.marks[se.id]?.[s.id] !== undefined);
      const present = marked.filter(se => reg.marks[se.id][s.id]).length;
      return { id: s.id, present, held: marked.length, pct: percent(present, marked.length) };
    });
    const totalPresent = reg.sessions.reduce((a, s) => a + s.present, 0);
    const totalMarked = reg.sessions.reduce((a, s) => a + s.total, 0);
    return {
      perStudent: Object.fromEntries(perStudent.map(p => [p.id, p])),
      average: percent(totalPresent, totalMarked),
      below75: perStudent.filter(p => p.held > 0 && p.pct < 75).length,
    };
  }, [reg]);

  const exportCsv = () => {
    if (!reg || !selected || !stats) return;
    const header = ['Roll Number', 'Name', ...reg.sessions.map(s => `${s.date} ${s.startTime}`), 'Present', 'Held', '%'];
    const rows = reg.students.map(st => [
      st.rollNumber, st.name,
      ...reg.sessions.map(se => { const m = reg.marks[se.id]?.[st.id]; return m === undefined ? '' : m ? 'P' : 'A'; }),
      stats.perStudent[st.id].present, stats.perStudent[st.id].held, stats.perStudent[st.id].pct,
    ]);
    const csv = [header, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `attendance_${selected.courseCode || 'no-course'}_year${selected.academicYear}_${selected.section}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">View Attendance</h2>
        <p className="text-xs text-muted-foreground mt-0.5">Date-wise attendance for the courses you teach, by year and section</p>
      </div>

      {classesResult && !classesResult.success && <p className="rounded-2xl bg-destructive/5 px-4 py-3 text-sm text-destructive">{classesResult.error}</p>}
      {isLoading && <Skeleton className="h-40" />}

      {classesResult?.success && !classes.length && (
        <Card><CardContent className="py-14 text-center">
          <BarChart3 className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <p className="text-sm font-semibold">No attendance yet</p>
          <p className="text-xs text-muted-foreground mt-1">Your classes will appear here once they are on the timetable or attendance has been posted.</p>
        </CardContent></Card>
      )}

      {classes.length > 0 && (
        <div className="space-y-3">
          <div className="inline-flex flex-wrap gap-1 p-1 rounded-full bg-background shadow-inset">
            {years.map(y => <button key={y} type="button" className={chip(year === y)} onClick={() => setYear(y)}>{YEAR_LABELS[y]}</button>)}
          </div>
          <div className="flex flex-wrap gap-2">
            {yearClasses.map(c => (
              <button
                key={c.key}
                type="button"
                onClick={() => setSelected(c)}
                className={`px-4 py-2 rounded-2xl text-left text-xs transition-all ${selected?.key === c.key ? 'bg-primary text-primary-foreground shadow-accent' : 'bg-card shadow-raised-sm hover:text-primary'}`}
              >
                <span className="block font-semibold">{c.courseCode || 'Course not set'} • Section {c.section}</span>
                <span className={`block text-[10px] ${selected?.key === c.key ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>{c.courseName ? `${c.courseName} • ` : ''}{c.sessions} class{c.sessions === 1 ? '' : 'es'}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {selected && (isFetching && !reg ? <Skeleton className="h-64" /> : regResult && !regResult.success ? (
        <p className="text-sm text-destructive">{regResult.error}</p>
      ) : reg && stats && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatTile label="Classes held" value={reg.sessions.length} />
            <StatTile label="Students" value={reg.students.length} />
            <StatTile label="Average attendance" value={`${stats.average}%`} />
            <StatTile label="Below 75%" value={stats.below75} />
          </div>

          {!reg.sessions.length ? (
            <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No attendance has been posted for this class yet.</CardContent></Card>
          ) : (
            <Card>
              <CardContent className="p-0">
                <div className="flex items-center justify-between px-5 py-3">
                  <p className="text-sm font-semibold">{selected.courseCode || 'Course not set'} • {YEAR_LABELS[selected.academicYear]} • Section {selected.section}</p>
                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={exportCsv}><Download className="w-3.5 h-3.5" />Export CSV</Button>
                </div>
                <div className="overflow-x-auto pb-2">
                  <table className="w-full text-xs border-separate border-spacing-0">
                    <thead>
                      <tr className="text-muted-foreground">
                        <th className="sticky left-0 z-10 bg-card text-left font-semibold px-5 py-2 min-w-[180px]">Student</th>
                        {reg.sessions.map(s => (
                          <th key={s.id} className="px-2 py-2 font-medium text-center whitespace-nowrap" title={s.postedByName ? `Posted by ${s.postedByName}` : undefined}>
                            <span className="block text-foreground">{shortDate(s.date)}</span>
                            <span className="block text-[10px]">{formatMinutes(toMinutes(s.startTime))}</span>
                          </th>
                        ))}
                        <th className="px-4 py-2 font-semibold text-right">%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reg.students.map(st => {
                        const p = stats.perStudent[st.id];
                        return (
                          <tr key={st.id} className="hover:bg-background/50">
                            <td className="sticky left-0 z-10 bg-card px-5 py-1.5 border-t border-border/50">
                              <span className="font-mono font-semibold">{st.rollNumber || '—'}</span>
                              <span className="block text-[10px] text-muted-foreground truncate max-w-[160px]">{st.name}</span>
                            </td>
                            {reg.sessions.map(se => {
                              const m = reg.marks[se.id]?.[st.id];
                              return (
                                <td key={se.id} className="text-center px-2 py-1.5 border-t border-border/50">
                                  {m === undefined ? <span className="text-muted-foreground">–</span>
                                    : <span className={`inline-flex w-6 h-6 items-center justify-center rounded-full text-[10px] font-bold ${m ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'}`}>{m ? 'P' : 'A'}</span>}
                                </td>
                              );
                            })}
                            <td className={`text-right px-4 py-1.5 border-t border-border/50 font-semibold tabular-nums ${p.held && p.pct < 75 ? 'text-rose-600' : ''}`}>{p.held ? `${p.pct}%` : '–'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      ))}
    </div>
  );
}
