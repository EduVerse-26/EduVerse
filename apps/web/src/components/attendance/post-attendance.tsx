'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, Clock, MapPin, Send, UserPlus, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useServerAuth } from '@/lib/use-server-auth';
import {
  assignAttendanceAction, getAssignableFacultyAction, getClassRosterAction, getTodayClassesAction,
  postAttendanceAction, unassignAttendanceAction, type TodayClass,
} from '@/lib/attendance-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';
import { formatMinutes, toMinutes } from '@/lib/attendance-rules';

const WINDOW_BADGE = {
  upcoming: { label: 'Not open yet', variant: 'secondary' as const },
  open: { label: 'Open now', variant: 'success' as const },
  closed: { label: 'Closed', variant: 'outline' as const },
};

function PostDialog({ cls, onClose }: { cls: TodayClass; onClose: () => void }) {
  const { auth } = useServerAuth();
  const queryClient = useQueryClient();
  const [present, setPresent] = useState<Set<string> | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['attendanceRoster', cls.slotId],
    queryFn: () => getClassRosterAction(auth, cls.slotId),
    gcTime: 0,
  });
  const roster = data?.success ? data.data : null;
  const marked = present ?? new Set(roster?.students.filter(s => s.present).map(s => s.id) || []);

  const toggle = (id: string) => setPresent(() => { const next = new Set(marked); next.has(id) ? next.delete(id) : next.add(id); return next; });

  const save = useMutation({
    mutationFn: () => postAttendanceAction(auth, cls.slotId, [...marked]),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(`Attendance posted: ${res.data.present} present, ${res.data.total - res.data.present} absent`);
      queryClient.invalidateQueries({ queryKey: ['todayClasses'] });
      onClose();
    },
    onError: () => toast.error('Could not post attendance. Please try again.'),
  });

  const total = roster?.students.length || 0;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{cls.missingCourse ? 'Course not set' : `${cls.courseCode} • ${cls.courseName}`}</DialogTitle>
          <DialogDescription>
            {YEAR_LABELS[cls.academicYear]} • Section {cls.section} • Tap a roll number to mark the student present. Everyone else is marked absent.
            {roster && <> Closes at <strong>{roster.closesAtLabel}</strong>.</>}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? <Skeleton className="h-60 w-full" /> : data && !data.success ? (
          <p className="text-sm text-destructive">{data.error}</p>
        ) : roster && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success" className="text-xs">{marked.size} present</Badge>
              <Badge variant="destructive" className="text-xs">{total - marked.size} absent</Badge>
              <span className="text-xs text-muted-foreground">{total} students</span>
              <div className="ml-auto flex gap-2">
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setPresent(new Set(roster.students.map(s => s.id)))}>Mark all present</Button>
                <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setPresent(new Set())}>Clear</Button>
              </div>
            </div>
            {total === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">No students found for this class. Check that students have this year and section set.</p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
                {roster.students.map(s => {
                  const on = marked.has(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggle(s.id)}
                      title={s.name}
                      aria-pressed={on}
                      className={`h-14 rounded-2xl px-2 text-center transition-all ${on
                        ? 'bg-emerald-600 text-white shadow-raised-sm'
                        : 'bg-card text-foreground shadow-raised-sm hover:text-primary active:shadow-inset'}`}
                    >
                      <span className="block font-mono text-xs font-semibold truncate">{s.rollNumber || s.name}</span>
                      <span className={`block text-[10px] truncate ${on ? 'text-white/80' : 'text-muted-foreground'}`}>{on ? 'Present' : s.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" className="gap-1.5" onClick={() => save.mutate()} disabled={!roster || total === 0 || save.isPending}>
            <Send className="w-3.5 h-3.5" />{save.isPending ? 'Posting…' : cls.posted ? 'Update attendance' : 'Post attendance'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ cls, onClose }: { cls: TodayClass; onClose: () => void }) {
  const { auth } = useServerAuth();
  const queryClient = useQueryClient();
  const [facultyId, setFacultyId] = useState('');
  const { data: faculty = [], isLoading } = useQuery({ queryKey: ['assignableFaculty'], queryFn: () => getAssignableFacultyAction(auth) });

  const assign = useMutation({
    mutationFn: () => assignAttendanceAction(auth, cls.slotId, facultyId),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(`Assigned to ${faculty.find(f => f.id === facultyId)?.name}. They have been notified by email.`);
      queryClient.invalidateQueries({ queryKey: ['todayClasses'] });
      onClose();
    },
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !assign.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign attendance</DialogTitle>
          <DialogDescription>
            Ask another faculty member to post today&apos;s attendance for {cls.courseCode}, {YEAR_LABELS[cls.academicYear]} Section {cls.section}. They can post between {cls.opensAtLabel} and {cls.closesAtLabel}.
          </DialogDescription>
        </DialogHeader>
        <Select value={facultyId} onValueChange={setFacultyId} disabled={isLoading}>
          <SelectTrigger className="h-10 text-sm"><SelectValue placeholder={isLoading ? 'Loading…' : 'Choose faculty'} /></SelectTrigger>
          <SelectContent>
            {faculty.map(f => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
          </SelectContent>
        </Select>
        {!isLoading && !faculty.length && <p className="text-xs text-muted-foreground">No other faculty in your department.</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={assign.isPending}>Cancel</Button>
          <Button size="sm" onClick={() => assign.mutate()} disabled={!facultyId || assign.isPending}>{assign.isPending ? 'Assigning…' : 'Assign'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Today's classes for the signed-in faculty member, each with Post and Assign. */
export function PostAttendance() {
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const [posting, setPosting] = useState<TodayClass | null>(null);
  const [assigning, setAssigning] = useState<TodayClass | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['todayClasses'],
    queryFn: () => getTodayClassesAction(auth),
    enabled: ready,
    refetchInterval: 30_000,
  });
  const today = data?.success ? data.data : null;

  const unassign = useMutation({
    mutationFn: (slotId: string) => unassignAttendanceAction(auth, slotId),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success('Class taken back. You can post it yourself.');
      queryClient.invalidateQueries({ queryKey: ['todayClasses'] });
    },
  });

  const dateLabel = useMemo(() => (today ? new Date(`${today.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : ''), [today]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Post Attendance</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Attendance opens 5 minutes before each class and closes 15 minutes after it starts.</p>
        </div>
        {today && (
          <span className="inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-full bg-background shadow-inset">
            <CalendarDays className="w-3.5 h-3.5 text-primary" />{dateLabel} • {formatMinutes(today.nowMinutes)}
          </span>
        )}
      </div>

      {data && !data.success && <p className="rounded-2xl bg-destructive/5 px-4 py-3 text-sm text-destructive">{data.error}</p>}

      {isLoading && <div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-24" />)}</div>}

      {today && !today.classes.length && (
        <Card>
          <CardContent className="py-14 text-center">
            <CalendarDays className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
            <p className="text-sm font-semibold">No classes for you today</p>
            <p className="text-xs text-muted-foreground mt-1">Classes come from your department timetable. Ask your HOD if a class is missing.</p>
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {today?.classes.map(cls => {
          const w = WINDOW_BADGE[cls.window];
          const assignedAway = cls.role === 'owner' && cls.assignedTo && !cls.posted;
          return (
            <Card key={cls.slotId} className={cls.window === 'open' && !cls.posted && !assignedAway ? 'ring-2 ring-emerald-500/40' : ''}>
              <CardContent className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-sm">{cls.missingCourse ? 'Course not set' : `${cls.courseCode} • ${cls.courseName}`}</h3>
                    <Badge variant={w.variant} className="text-[10px]">{w.label}</Badge>
                    {cls.posted && <Badge variant="success" className="text-[10px] gap-1"><CheckCircle2 className="w-3 h-3" />Posted {cls.presentCount}/{cls.totalStudents}</Badge>}
                    {cls.role === 'delegate' && <Badge variant="info" className="text-[10px]">Assigned by {cls.ownerName}</Badge>}
                  </div>
                  <div className="flex items-center gap-4 flex-wrap text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Users className="w-3.5 h-3.5" />{YEAR_LABELS[cls.academicYear]} • Section {cls.section}</span>
                    <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{formatMinutes(toMinutes(cls.startTime))}{cls.endTime ? ` – ${formatMinutes(toMinutes(cls.endTime))}` : ''}</span>
                    {cls.room && <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{cls.room}</span>}
                    <span>Attendance: {cls.opensAtLabel} – {cls.closesAtLabel}</span>
                  </div>
                  {cls.missingCourse && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">The HOD hasn&apos;t set a course for this class. You can still post attendance; ask the HOD to add the course in the timetable.</p>
                  )}
                  {cls.posted && cls.postedByName && <p className="text-[11px] text-muted-foreground">Posted by {cls.postedByName}</p>}
                  {assignedAway && <p className="text-[11px] text-sky-700 dark:text-sky-400">Assigned to {cls.assignedTo!.name} — they will post this class.</p>}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {assignedAway ? (
                    <Button size="sm" variant="outline" className="h-9 gap-1.5" disabled={unassign.isPending || cls.window === 'closed'} onClick={() => unassign.mutate(cls.slotId)}>
                      <X className="w-3.5 h-3.5" />Take back
                    </Button>
                  ) : cls.role === 'owner' && (
                    <Button size="sm" variant="outline" className="h-9 gap-1.5" disabled={!cls.canAssign} onClick={() => setAssigning(cls)}>
                      <UserPlus className="w-3.5 h-3.5" />Assign
                    </Button>
                  )}
                  <Button size="sm" className="h-9 gap-1.5" disabled={!cls.canPost} onClick={() => setPosting(cls)}
                    title={cls.window === 'upcoming' ? `Opens at ${cls.opensAtLabel}` : cls.window === 'closed' ? `Closed at ${cls.closesAtLabel}` : undefined}>
                    <Send className="w-3.5 h-3.5" />{cls.posted ? 'Edit' : 'Post'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {posting && <PostDialog cls={posting} onClose={() => setPosting(null)} />}
      {assigning && <AssignDialog cls={assigning} onClose={() => setAssigning(null)} />}
    </div>
  );
}
