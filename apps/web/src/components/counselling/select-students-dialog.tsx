'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { getCounsellingRosterAction, setCounselleesAction } from '@/lib/counselling-actions';
import type { RosterStudent } from '@/lib/counselling-rules';
import { YEAR_LABELS } from '@/lib/resource-audience';

function Picker({ roster, onClose }: { roster: RosterStudent[]; onClose: () => void }) {
  const { user } = useAuth();
  const { auth } = useServerAuth();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(() => new Set(roster.filter(s => s.counsellorId === user?.id).map(s => s.id)));
  const [year, setYear] = useState(() => String([1, 2, 3, 4].find(y => roster.some(s => s.academicYear === y)) || 1));
  const [search, setSearch] = useState('');

  const yearStudents = useMemo(() => roster.filter(s => s.academicYear === Number(year)), [roster, year]);
  const q = search.trim().toLowerCase();
  const shown = yearStudents.filter(s => !q || s.name.toLowerCase().includes(q) || s.rollNumber.toLowerCase().includes(q));
  const available = shown.filter(s => !s.counsellorId || s.counsellorId === user?.id);
  const allShownSelected = available.length > 0 && available.every(s => selected.has(s.id));
  const unknownYear = roster.filter(s => !s.academicYear).length;
  const takenInYear = yearStudents.filter(s => s.counsellorId && s.counsellorId !== user?.id).length;

  const update = (fn: (next: Set<string>) => void) => setSelected(prev => { const next = new Set(prev); fn(next); return next; });

  const save = useMutation({
    mutationFn: () => setCounselleesAction(auth, [...selected]),
    onSuccess: (res) => {
      if (!res.success) {
        toast.error(res.error);
        queryClient.invalidateQueries({ queryKey: ['counsellingRoster'] });
        return;
      }
      toast.success(`Your counselling list was updated (${res.data.added} added, ${res.data.removed} removed).`);
      queryClient.invalidateQueries({ queryKey: ['counsellingRoster'] });
      queryClient.invalidateQueries({ queryKey: ['myCounsellees'] });
      onClose();
    },
    onError: () => toast.error('Could not save your selection. Please try again.'),
  });

  return (
    <>
      <div className="space-y-3">
        <Tabs value={year} onValueChange={setYear}>
          <TabsList className="h-auto p-1 bg-muted/60 flex-wrap">
            {[1, 2, 3, 4].map(y => {
              const inYear = roster.filter(s => s.academicYear === y);
              const picked = inYear.filter(s => selected.has(s.id)).length;
              return <TabsTrigger key={y} value={String(y)}>{YEAR_LABELS[y]} ({picked}/{inYear.length})</TabsTrigger>;
            })}
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or roll number" className="pl-8 h-9 text-xs rounded-xl" />
          </div>
          <label className="flex items-center gap-1.5 text-xs cursor-pointer shrink-0">
            <input
              type="checkbox"
              className="accent-primary"
              checked={allShownSelected}
              disabled={!available.length}
              onChange={() => update(next => available.forEach(s => (allShownSelected ? next.delete(s.id) : next.add(s.id))))}
            />
            Select all
          </label>
        </div>

        {takenInYear > 0 && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
            {takenInYear === yearStudents.length ? 'All' : takenInYear} {YEAR_LABELS[Number(year)]} student{takenInYear === 1 ? '' : 's'} already {takenInYear === 1 ? 'has' : 'have'} a counsellor and can&apos;t be selected.
            A student can have only one counsellor, so their current counsellor must remove them first.
          </p>
        )}

        <div className="rounded-xl border border-border/70 divide-y divide-border/60 max-h-80 overflow-y-auto">
          {shown.map(s => {
            const taken = !!s.counsellorId && s.counsellorId !== user?.id;
            return (
              <label key={s.id} className={`flex items-center gap-3 px-3 py-2 text-xs ${taken ? 'opacity-60' : 'cursor-pointer hover:bg-muted/30'}`}>
                <input
                  type="checkbox"
                  className="accent-primary"
                  disabled={taken}
                  checked={selected.has(s.id)}
                  onChange={() => update(next => (next.has(s.id) ? next.delete(s.id) : next.add(s.id)))}
                />
                <span className="flex-1 min-w-0 truncate font-medium">{s.name}</span>
                <span className="text-muted-foreground shrink-0">{s.rollNumber || '—'}{s.section ? ` • Sec ${s.section}` : ''}</span>
                {taken && <span className="text-[10px] text-amber-700 dark:text-amber-400 shrink-0">With {s.counsellorName}</span>}
              </label>
            );
          })}
          {!shown.length && <p className="p-6 text-center text-xs text-muted-foreground">{q ? 'No students match your search.' : `No ${YEAR_LABELS[Number(year)]} students in your department.`}</p>}
        </div>

        <p className="text-[11px] text-muted-foreground">
          {selected.size} selected in total.
          {unknownYear > 0 && ` ${unknownYear} student${unknownYear === 1 ? ' has' : 's have'} no year set and can't be listed here.`}
        </p>
      </div>

      <DialogFooter className="gap-2">
        <Button variant="outline" size="sm" onClick={onClose} disabled={save.isPending}>Cancel</Button>
        <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save Selection'}</Button>
      </DialogFooter>
    </>
  );
}

/** Year-wise picker for the students a HOD / faculty member counsels. */
export function SelectStudentsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { auth, ready } = useServerAuth();
  const { data, isFetching } = useQuery({
    queryKey: ['counsellingRoster'],
    queryFn: () => getCounsellingRosterAction(auth),
    enabled: open && ready,
    staleTime: 0,
    gcTime: 0,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Select Counselling Students</DialogTitle>
          <DialogDescription>Choose your students from each year of your department. Each student can have one counsellor.</DialogDescription>
        </DialogHeader>
        {data && !data.success ? (
          <p className="text-xs text-destructive">{data.error}</p>
        ) : data?.success && !isFetching ? (
          <Picker roster={data.data} onClose={() => onOpenChange(false)} />
        ) : (
          <Skeleton className="h-72 w-full rounded-xl" />
        )}
      </DialogContent>
    </Dialog>
  );
}
