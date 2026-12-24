'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Video } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { getMeetingFormAction, saveMeetingAction } from '@/lib/meeting-actions';
import { getDepartmentSectionsAction } from '@/lib/resource-audience-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';
import { DURATIONS, type FacultyInvite, type Meeting } from '@/lib/meeting-rules';
import { fieldLabel, fromLocalInput, textareaCls, toLocalInput } from '@/components/assessments/shared';

const chip = (on: boolean) =>
  `h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors ${on ? 'bg-primary/10 border-primary/40 text-primary' : 'bg-background border-border/70 text-muted-foreground hover:text-foreground'}`;

/** Create or edit a meeting. Who can be invited is decided by the server from the host's role. */
export function MeetingDialog({ open, onOpenChange, editing }: { open: boolean; onOpenChange: (o: boolean) => void; editing?: Meeting | null }) {
  const router = useRouter();
  const { user } = useAuth();
  const section = usePathname().split('/')[1] || user?.role; // '/faculty' when an HOD works as faculty
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startNow, setStartNow] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [duration, setDuration] = useState(60);
  const [inviteFaculty, setInviteFaculty] = useState<FacultyInvite>('none');
  const [facultyIds, setFacultyIds] = useState<string[]>([]);
  const [includeStudents, setIncludeStudents] = useState(true);
  const [academicYear, setAcademicYear] = useState<number | null>(null);
  const [sections, setSections] = useState<string[]>([]);

  const { data: formResult } = useQuery({
    queryKey: ['meetingForm', user?.id],
    queryFn: () => getMeetingFormAction(auth),
    enabled: open && ready,
  });
  const form = formResult?.success ? formResult.data : null;
  const { data: sectionsByYear } = useQuery({
    queryKey: ['departmentSections', user?.departmentId],
    queryFn: () => getDepartmentSectionsAction(auth, user?.departmentId),
    enabled: open && ready,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (!open) return;
    setTitle(editing?.title || '');
    setDescription(editing?.description || '');
    setStartNow(!editing);
    setStartsAt(editing ? toLocalInput(editing.startsAt) : toLocalInput(new Date(Date.now() + 60 * 60_000).toISOString()));
    setDuration(editing ? Math.max(5, Math.round((Date.parse(editing.endsAt) - Date.parse(editing.startsAt)) / 60_000)) : 60);
    setInviteFaculty(editing?.inviteFaculty || 'none');
    setFacultyIds(editing?.facultyIds || []);
    setIncludeStudents(editing ? editing.includeStudents : true);
    setAcademicYear(editing?.academicYear ?? null);
    setSections(editing?.sections || []);
  }, [open, editing]);

  const isFacultyHost = form ? !form.canInviteFaculty : user?.role === 'faculty';
  const studentsInvited = isFacultyHost || includeStudents;
  const yearSections = (academicYear && sectionsByYear?.[academicYear]) || ['A', 'B', 'C'];

  const save = useMutation({
    mutationFn: () => saveMeetingAction(auth, {
      id: editing?.id, title, description,
      startsAt: startNow ? new Date().toISOString() : fromLocalInput(startsAt),
      durationMinutes: duration,
      inviteFaculty: isFacultyHost ? 'none' : inviteFaculty,
      facultyIds, includeStudents: studentsInvited, academicYear, sections,
    }),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
      onOpenChange(false);
      if (!editing && startNow) {
        router.push(`/${section}/meetings/${res.data.id}`);
      } else {
        toast.success(editing ? 'Meeting updated' : 'Meeting scheduled. Invitees have been notified.');
      }
    },
    onError: () => toast.error('Could not save the meeting. Please try again.'),
  });

  const nobodyInvited = !studentsInvited && inviteFaculty === 'none';
  const valid = title.trim().length >= 3 && !nobodyInvited && (inviteFaculty !== 'selected' || facultyIds.length > 0) && (startNow || !!startsAt);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!save.isPending) onOpenChange(o); }}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Video className="w-4 h-4 text-primary" />{editing ? 'Edit Meeting' : 'New Meeting'}</DialogTitle>
          <DialogDescription>Only the people you invite can see and join this meeting.</DialogDescription>
        </DialogHeader>

        {formResult && !formResult.success ? <p className="text-xs text-destructive">{formResult.error}</p> : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className={fieldLabel}>Title</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} placeholder="e.g. Department review, Unit 3 doubt clearing" className="h-9 text-xs rounded-xl" />
            </div>
            <div className="space-y-1.5">
              <Label className={fieldLabel}>Description <span className="normal-case font-normal">(optional)</span></Label>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={2000} className={textareaCls} placeholder="Agenda or notes for invitees" />
            </div>

            <div className="space-y-1.5">
              <Label className={fieldLabel}>When</Label>
              {!editing && (
                <div className="flex gap-1.5">
                  <button type="button" className={chip(startNow)} onClick={() => setStartNow(true)}>Start now</button>
                  <button type="button" className={chip(!startNow)} onClick={() => setStartNow(false)}>Schedule for later</button>
                </div>
              )}
              <div className={`grid grid-cols-1 gap-3 ${startNow ? '' : 'sm:grid-cols-2'}`}>
                {!startNow && (
                  <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="h-9 text-xs rounded-xl" />
                )}
                <Select value={String(duration)} onValueChange={(v) => setDuration(Number(v))}>
                  <SelectTrigger className="h-9 text-xs rounded-xl"><SelectValue /></SelectTrigger>
                  <SelectContent className="rounded-xl text-xs">
                    {[...new Set([...DURATIONS, duration])].sort((a, b) => a - b).map(d => (
                      <SelectItem key={d} value={String(d)}>{d < 60 ? `${d} minutes` : `${d / 60} hour${d === 60 ? '' : 's'}`}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="rounded-xl border border-primary/25 bg-primary/[0.03] p-3 space-y-3">
              <Label className={fieldLabel}>Invite</Label>

              {!isFacultyHost && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold">Faculty</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(['none', 'all', 'selected'] as FacultyInvite[]).map(o => (
                      <button key={o} type="button" className={chip(inviteFaculty === o)} onClick={() => setInviteFaculty(o)}>
                        {o === 'none' ? 'No faculty' : o === 'all' ? 'All department faculty' : 'Select faculty'}
                      </button>
                    ))}
                  </div>
                  {inviteFaculty === 'selected' && (
                    <div className="rounded-lg border border-border/70 bg-background divide-y divide-border/60 max-h-40 overflow-y-auto">
                      {form?.faculty.map(f => (
                        <label key={f.id} className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-muted/30">
                          <input
                            type="checkbox" className="accent-primary" checked={facultyIds.includes(f.id)}
                            onChange={() => setFacultyIds(p => (p.includes(f.id) ? p.filter(x => x !== f.id) : [...p, f.id]))}
                          />
                          {f.name}
                        </label>
                      ))}
                      {!form?.faculty.length && <p className="p-3 text-xs text-muted-foreground">No faculty in your department.</p>}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                {isFacultyHost ? <p className="text-[11px] font-semibold">Students</p> : (
                  <label className="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
                    <input type="checkbox" className="accent-primary" checked={includeStudents} onChange={(e) => setIncludeStudents(e.target.checked)} />
                    Students
                  </label>
                )}
                {studentsInvited && (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className={chip(academicYear === null)} onClick={() => { setAcademicYear(null); setSections([]); }}>All years</button>
                      {[1, 2, 3, 4].map(y => (
                        <button key={y} type="button" className={chip(academicYear === y)} onClick={() => { setAcademicYear(y); setSections([]); }}>{YEAR_LABELS[y]}</button>
                      ))}
                    </div>
                    {academicYear && (
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" className={chip(!sections.length)} onClick={() => setSections([])}>All sections</button>
                        {yearSections.map(s => {
                          const on = sections.includes(s);
                          return <button key={s} type="button" className={chip(on)} onClick={() => setSections(p => (on ? p.filter(x => x !== s) : [...p, s].sort()))}>Section {s}</button>;
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
              {nobodyInvited && <p className="text-[11px] text-amber-700 dark:text-amber-400">Invite faculty, students, or both.</p>}
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" onClick={() => save.mutate()} disabled={!valid || save.isPending || !form}>
            {save.isPending ? 'Saving…' : editing ? 'Save Changes' : startNow ? 'Start Meeting' : 'Schedule Meeting'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
