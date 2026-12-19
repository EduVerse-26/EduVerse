'use client';
import { usePathname } from 'next/navigation';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CalendarClock, ClipboardList, Plus, Users, Video } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { cancelMeetingAction, endMeetingAction, listMeetingsAction, type MeetingListItem } from '@/lib/meeting-actions';
import { audienceSummary, canHostMeetings, type Meeting } from '@/lib/meeting-rules';
import { YEAR_LABELS } from '@/lib/resource-audience';
import { ConfirmDialog, formatWhen } from '@/components/assessments/shared';
import { MeetingDialog } from './meeting-dialog';
import { AttendanceDialog, formatAttendedTime } from './attendance-dialog';

/** Meetings page for HOD, Faculty and Students. */
export function MeetingsBoard() {
  const { user } = useAuth();
  const basePath = usePathname().split('/')[1] || user?.role; // '/faculty' when an HOD works as faculty
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const canHost = !!user && canHostMeetings(user.role);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Meeting | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'cancel' | 'end'; meeting: MeetingListItem } | null>(null);
  const [attendanceFor, setAttendanceFor] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['meetings', user?.id],
    queryFn: () => listMeetingsAction(auth),
    enabled: ready,
    refetchInterval: 30_000,
  });
  const meetings = data?.success ? data.data.meetings : [];
  const live = meetings.filter(m => m.status === 'open').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const upcoming = meetings.filter(m => m.status === 'upcoming').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const past = meetings.filter(m => m.status === 'ended').slice(0, 20);

  const act = useMutation({
    mutationFn: ({ kind, meeting }: { kind: 'cancel' | 'end'; meeting: MeetingListItem }) =>
      kind === 'cancel' ? cancelMeetingAction(auth, meeting.id) : endMeetingAction(auth, meeting.id),
    onSuccess: (res, { kind }) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(kind === 'cancel' ? 'Meeting cancelled' : 'Meeting ended for everyone');
      setConfirm(null);
      queryClient.invalidateQueries({ queryKey: ['meetings'] });
    },
  });

  const card = (m: MeetingListItem) => (
    <Card key={m.id} className={`border shadow-xs ${m.status === 'open' ? 'border-emerald-500/40' : 'border-border/70'}`}>
      <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-sm">{m.title}</h3>
            {m.status === 'open' && <Badge variant="success" className="text-[10px]">Open now</Badge>}
            {m.status === 'upcoming' && <Badge variant="secondary" className="text-[10px]">Upcoming</Badge>}
            {m.status === 'ended' && <Badge variant="outline" className="text-[10px]">Ended</Badge>}
            {m.isHost && <Badge variant="outline" className="text-[10px] text-primary border-primary/30">Host</Badge>}
            {!m.isHost && !m.isInvitee && <Badge variant="outline" className="text-[10px]">Department meeting</Badge>}
            {m.isInvitee && !m.isHost && m.myAttendedSeconds !== null && (
              <Badge variant="success" className="text-[10px]">Attended • {formatAttendedTime(m.myAttendedSeconds)}</Badge>
            )}
            {m.isInvitee && !m.isHost && m.status === 'ended' && m.myAttendedSeconds === null && (
              <Badge variant="destructive" className="text-[10px]">Missed</Badge>
            )}
          </div>
          {m.description && <p className="text-xs text-muted-foreground line-clamp-2">{m.description}</p>}
          <div className="flex items-center gap-4 flex-wrap text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1"><CalendarClock className="w-3 h-3" />{formatWhen(m.startsAt)} – {new Date(m.endsAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
            {!m.isHost && <span>Host: {m.hostName}</span>}
            {(m.isHost || m.canViewAttendance) && <span className="flex items-center gap-1"><Users className="w-3 h-3" />{audienceSummary(m, YEAR_LABELS)}</span>}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {m.canViewAttendance && m.status !== 'upcoming' && (
            <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => setAttendanceFor(m.id)}>
              <ClipboardList className="w-3.5 h-3.5" />Attendance
            </Button>
          )}
          {m.isHost && m.status !== 'ended' && (
            <>
              <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setEditing(m)}>Edit</Button>
              {m.status === 'open'
                ? <Button variant="ghost" size="sm" className="h-8 text-xs text-destructive" onClick={() => setConfirm({ kind: 'end', meeting: m })}>End</Button>
                : <Button variant="ghost" size="sm" className="h-8 text-xs text-destructive" onClick={() => setConfirm({ kind: 'cancel', meeting: m })}>Cancel</Button>}
            </>
          )}
          {m.status !== 'ended' && (m.isInvitee || m.isHost) && (m.status === 'open' || m.isHost ? (
            <Button asChild size="sm" className="h-8 text-xs gap-1.5">
              <Link href={`/${basePath}/meetings/${m.id}`}><Video className="w-3.5 h-3.5" />{m.isHost ? 'Start / Join' : 'Join'}</Link>
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="h-8 text-xs" disabled>Opens 15 min before</Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );

  const section = (title: string, list: MeetingListItem[]) => list.length > 0 && (
    <div className="space-y-3">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title} ({list.length})</h3>
      {list.map(card)}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Meetings</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {canHost ? 'Start or schedule video meetings and invite your department' : 'Video meetings you have been invited to'}
          </p>
        </div>
        {canHost && (
          <Button size="sm" className="h-9 gap-1.5 rounded-xl" onClick={() => setCreating(true)}>
            <Plus className="w-4 h-4" /> New Meeting
          </Button>
        )}
      </div>

      {data && !data.success && <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{data.error}</p>}
      {data?.success && !data.data.videoConfigured && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          {canHost
            ? 'Video calling is not set up yet, so meetings can be scheduled but not joined. Add the LiveKit keys to the server settings to enable calls.'
            : 'Video calls are not available yet. You can still see your upcoming meetings.'}
        </div>
      )}

      {isLoading && <div className="space-y-3">{[0, 1].map(i => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>}
      {section('Open now', live)}
      {section('Upcoming', upcoming)}
      {section('Past', past)}
      {!isLoading && data?.success && !meetings.length && (
        <div className="py-16 text-center flex flex-col items-center border border-border/70 rounded-2xl bg-card">
          <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mb-3"><Video className="w-6 h-6 text-muted-foreground" /></div>
          <p className="font-semibold text-sm">No meetings yet</p>
          <p className="text-xs text-muted-foreground mt-1">{canHost ? 'Click New Meeting to start one now or schedule it.' : 'Meetings you are invited to will appear here.'}</p>
        </div>
      )}

      <AttendanceDialog meetingId={attendanceFor} onClose={() => setAttendanceFor(null)} />
      <MeetingDialog open={creating || !!editing} onOpenChange={(o) => { if (!o) { setCreating(false); setEditing(null); } }} editing={editing} />
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === 'end' ? 'End meeting for everyone?' : 'Cancel meeting?'}
        description={confirm?.kind === 'end'
          ? `Everyone in "${confirm?.meeting.title}" will be disconnected and nobody can rejoin.`
          : `"${confirm?.meeting.title}" will be removed for all invitees.`}
        confirmLabel={confirm?.kind === 'end' ? 'End meeting' : 'Cancel meeting'}
        pending={act.isPending}
        onConfirm={() => confirm && act.mutate(confirm)}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
