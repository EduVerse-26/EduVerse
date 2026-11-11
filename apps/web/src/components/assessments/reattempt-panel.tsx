'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, UserPlus, Ban, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useServerAuth } from '@/lib/use-server-auth';
import { grantReattemptAction, revokeGrantAction, getExamGrantsAndRosterAction, type GrantInfo } from '@/lib/assessments-actions';
import type { ExamKind } from '@/lib/exam-session-store';
import { fieldLabel, textareaCls, formatWhen } from './shared';

const WINDOWS = [
  { hours: 1, label: '1 hour' },
  { hours: 3, label: '3 hours' },
  { hours: 24, label: '24 hours' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '7 days' },
];

/** Button + dialog to let one student attempt again (or attempt late). */
export function GrantAttemptButton({
  kind, examId, student, mode, onGranted,
}: {
  kind: ExamKind;
  examId: string;
  student: { id: string; name: string };
  mode: 'reattempt' | 'late';
  onGranted?: () => void;
}) {
  const { auth } = useServerAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState('');

  const grant = useMutation({
    mutationFn: () => grantReattemptAction(auth, { kind, examId, studentId: student.id, studentName: student.name, hours, reason }),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(`${student.name} can attempt until ${formatWhen(res.data.availableUntil)}`);
      setOpen(false);
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['examAccess', kind, examId] });
      queryClient.invalidateQueries({ queryKey: ['examSessions', kind, examId] });
      onGranted?.();
    },
  });

  const isRe = mode === 'reattempt';
  return (
    <>
      <Button
        type="button" variant="outline" size="sm" className="h-7 text-[11px] gap-1"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      >
        {isRe ? <RotateCcw className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
        {isRe ? 'Allow re-attempt' : 'Allow late attempt'}
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!grant.isPending) setOpen(o); }}>
        <DialogContent className="sm:max-w-md" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{isRe ? 'Allow re-attempt' : 'Allow late attempt'} — {student.name}</DialogTitle>
            <DialogDescription>
              {isRe
                ? kind === 'quiz'
                  ? 'Their current attempt will be archived (you can still see it) and they can take the quiz again. Exam-mode warnings are reset.'
                  : 'Their exam-mode warnings are reset and they can submit again. Earlier submissions are kept; the best score counts.'
                : 'They get a personal window to attempt, even if the exam has closed.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className={fieldLabel}>Available for</Label>
              <div className="flex flex-wrap gap-1.5">
                {WINDOWS.map(w => (
                  <button
                    key={w.hours}
                    type="button"
                    onClick={() => setHours(w.hours)}
                    className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium ${hours === w.hours ? 'bg-primary/10 border-primary/40 text-primary' : 'border-border/70 text-muted-foreground hover:text-foreground'}`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground">Until {formatWhen(new Date(Date.now() + hours * 3600_000).toISOString())}</p>
            </div>
            <div className="space-y-1.5">
              <Label className={fieldLabel}>Reason <span className="normal-case font-normal">(optional, shown to the student)</span></Label>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={textareaCls} placeholder="e.g. Power cut during the exam" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setOpen(false)} disabled={grant.isPending}>Cancel</Button>
            <Button size="sm" onClick={() => grant.mutate()} disabled={grant.isPending}>{grant.isPending ? 'Granting…' : 'Grant access'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const STATUS_TONE: Record<GrantInfo['status'], 'success' | 'secondary' | 'warning' | 'destructive'> = {
  active: 'success', used: 'secondary', expired: 'warning', revoked: 'destructive',
};

/**
 * Faculty panel: students who haven't attempted (with "Allow late attempt"),
 * and the history of re-attempt / late-attempt grants (with revoke).
 */
export function ExamAccessPanel({ kind, examId, attemptedIds, onChanged }: {
  kind: ExamKind;
  examId: string;
  attemptedIds: Set<string>;
  onChanged?: () => void;
}) {
  const { auth } = useServerAuth();
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['examAccess', kind, examId],
    queryFn: () => getExamGrantsAndRosterAction(auth, kind, examId),
  });

  const revoke = useMutation({
    mutationFn: (g: GrantInfo) => revokeGrantAction(auth, kind, examId, g.id),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success('Access revoked');
      queryClient.invalidateQueries({ queryKey: ['examAccess', kind, examId] });
    },
  });

  if (isLoading || !data) return null;
  const activeFor = new Set(data.grants.filter(g => g.status === 'active').map(g => g.studentId));
  const missing = data.roster.filter(s => !attemptedIds.has(s.id));

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label className={fieldLabel}>Not attempted ({missing.length})</Label>
        {missing.length ? (
          <div className="rounded-xl border border-border/70 divide-y divide-border/60 max-h-64 overflow-y-auto">
            {missing.map(s => (
              <div key={s.id} className="px-3 py-2 flex items-center gap-3 text-xs">
                <span className="flex-1 min-w-0 truncate">{s.name} <span className="text-muted-foreground">• {s.rollNumber || '—'} • Sec {s.section || '—'}</span></span>
                {activeFor.has(s.id)
                  ? <Badge variant="success" className="text-[10px]">Access granted</Badge>
                  : <GrantAttemptButton kind={kind} examId={examId} student={{ id: s.id, name: s.name }} mode="late" onGranted={onChanged} />}
              </div>
            ))}
          </div>
        ) : <p className="text-xs text-muted-foreground">Everyone in the class has attempted.</p>}
      </div>

      {data.grants.length > 0 && (
        <div className="space-y-2">
          <Label className={fieldLabel}>Re-attempt / late access granted ({data.grants.length})</Label>
          <div className="rounded-xl border border-border/70 divide-y divide-border/60">
            {data.grants.map(g => (
              <div key={g.id} className="px-3 py-2 flex items-center gap-3 text-xs">
                <div className="flex-1 min-w-0">
                  <p className="truncate font-medium">{g.studentName || g.studentId}</p>
                  <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Until {formatWhen(g.availableUntil)} • by {g.grantedByName || 'faculty'}{g.reason ? ` • ${g.reason}` : ''}
                  </p>
                </div>
                <Badge variant={STATUS_TONE[g.status]} className="text-[10px] capitalize">{g.status}</Badge>
                {g.status === 'active' && (
                  <Button variant="ghost" size="sm" className="h-7 text-[11px] gap-1 text-destructive" onClick={() => revoke.mutate(g)} disabled={revoke.isPending}>
                    <Ban className="w-3 h-3" /> Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
