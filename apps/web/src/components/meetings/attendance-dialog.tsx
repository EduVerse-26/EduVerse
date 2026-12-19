'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, UserCheck, UserX } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useServerAuth } from '@/lib/use-server-auth';
import { getMeetingAttendanceAction, type MeetingAttendanceReport } from '@/lib/meeting-actions';
import { formatWhen } from '@/components/assessments/shared';

/** "1h 05m", "12m 30s", "< 1 min" */
export function formatAttendedTime(seconds: number) {
  if (seconds < 60) return '< 1 min';
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m${s ? ` ${String(s).padStart(2, '0')}s` : ''}`;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const roleLabel = (role: string) => (role === 'student' ? 'Student' : role === 'faculty' ? 'Faculty' : role === 'hod' ? 'HOD' : role);

function downloadCsv(r: MeetingAttendanceReport) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    ['Name', 'Role', 'Details', 'Status', 'Time in meeting (minutes)', 'Times joined', 'First joined', 'Last seen'].map(esc).join(','),
    ...r.attended.map(a => [a.name, roleLabel(a.role), a.detail, 'Attended', (a.totalSeconds / 60).toFixed(1), a.joinCount, new Date(a.firstJoinedAt).toLocaleString(), new Date(a.lastSeenAt).toLocaleString()].map(esc).join(',')),
    ...r.missed.map(m => [m.name, roleLabel(m.role), m.detail, r.meeting.status === 'ended' ? 'Missed' : 'Not joined yet', 0, 0, '', ''].map(esc).join(',')),
  ];
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `attendance-${r.meeting.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Host / HOD: who attended a meeting (with time spent) and who missed it. */
export function AttendanceDialog({ meetingId, onClose }: { meetingId: string | null; onClose: () => void }) {
  const { auth, ready } = useServerAuth();
  const [tab, setTab] = useState<'attended' | 'missed'>('attended');
  const { data, isLoading } = useQuery({
    queryKey: ['meetingAttendance', meetingId],
    queryFn: () => getMeetingAttendanceAction(auth, meetingId!),
    enabled: ready && !!meetingId,
    refetchInterval: 30_000, // live while the meeting is running
    refetchOnMount: 'always',
  });
  const report = data?.success ? data.data : null;
  const ended = report?.meeting.status === 'ended';

  return (
    <Dialog open={!!meetingId} onOpenChange={(o) => { if (!o) { onClose(); setTab('attended'); } }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Meeting attendance</DialogTitle>
          <DialogDescription>
            {report ? `${report.meeting.title} • ${formatWhen(report.meeting.startsAt)} • Host: ${report.meeting.hostName}` : 'Who attended and who missed this meeting.'}
          </DialogDescription>
        </DialogHeader>

        {data && !data.success && <p className="text-xs text-destructive">{data.error}</p>}
        {isLoading && <Skeleton className="h-64 w-full rounded-xl" />}

        {report && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-border/70 p-2.5"><p className="text-lg font-bold">{report.invitedCount}</p><p className="text-[11px] text-muted-foreground">Invited</p></div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5"><p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{report.attended.length}</p><p className="text-[11px] text-muted-foreground">Attended</p></div>
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-2.5"><p className="text-lg font-bold text-rose-600 dark:text-rose-400">{report.missed.length}</p><p className="text-[11px] text-muted-foreground">{ended ? 'Missed' : 'Not joined yet'}</p></div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <Tabs value={tab} onValueChange={(v) => setTab(v as 'attended' | 'missed')}>
                <TabsList className="h-auto p-1 bg-muted/60">
                  <TabsTrigger value="attended" className="gap-1.5 text-xs"><UserCheck className="w-3.5 h-3.5" />Attended ({report.attended.length})</TabsTrigger>
                  <TabsTrigger value="missed" className="gap-1.5 text-xs"><UserX className="w-3.5 h-3.5" />{ended ? 'Missed' : 'Not joined'} ({report.missed.length})</TabsTrigger>
                </TabsList>
              </Tabs>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => downloadCsv(report)}><Download className="w-3.5 h-3.5" />CSV</Button>
            </div>

            <div className="rounded-xl border border-border/70 divide-y divide-border/60 max-h-96 overflow-y-auto">
              {tab === 'attended' && report.attended.map(a => (
                <div key={a.id} className="flex items-center gap-3 px-3 py-2.5 text-xs">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{a.name}{!a.invited && <span className="ml-1.5 text-[10px] text-muted-foreground">(not invited)</span>}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{roleLabel(a.role)}{a.detail ? ` • ${a.detail}` : ''}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold text-emerald-600 dark:text-emerald-400">{formatAttendedTime(a.totalSeconds)}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {time(a.firstJoinedAt)} – {time(a.lastSeenAt)}{a.joinCount > 1 ? ` • joined ${a.joinCount}×` : ''}
                    </p>
                  </div>
                </div>
              ))}
              {tab === 'missed' && report.missed.map(m => (
                <div key={m.id} className="flex items-center gap-3 px-3 py-2.5 text-xs">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{m.name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{roleLabel(m.role)}{m.detail ? ` • ${m.detail}` : ''}</p>
                  </div>
                  <Badge variant={ended ? 'destructive' : 'secondary'} className="text-[10px] shrink-0">{ended ? 'Missed' : 'Not joined yet'}</Badge>
                </div>
              ))}
              {tab === 'attended' && !report.attended.length && <p className="p-6 text-center text-xs text-muted-foreground">Nobody has joined this meeting{ended ? '' : ' yet'}.</p>}
              {tab === 'missed' && !report.missed.length && <p className="p-6 text-center text-xs text-muted-foreground">Everyone invited has joined.</p>}
            </div>

            <p className="text-[11px] text-muted-foreground">
              Time is counted while someone is connected to the call (updated every 30 seconds).
              {ended ? ' Invited students who missed it have been sent an alert.' : ' Students who miss it get an alert when the meeting ends.'}
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
