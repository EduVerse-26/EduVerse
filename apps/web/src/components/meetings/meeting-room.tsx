'use client';
import { usePathname } from 'next/navigation';

import '@livekit/components-styles';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  LiveKitRoom, PreJoin, VideoConference, useConnectionState, useLocalParticipant, useParticipants, type LocalUserChoices,
} from '@livekit/components-react';
import { ConnectionState, DisconnectReason, RoomEvent, type Participant } from 'livekit-client';
import { Copy, Hand, MicOff, PhoneOff, ShieldCheck, UserMinus, Users, Video, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { endMeetingAction, getMeetingJoinAction, meetingHeartbeatAction, muteParticipantsAction, removeParticipantAction } from '@/lib/meeting-actions';
import { ConfirmDialog } from '@/components/assessments/shared';

type Stage = 'prejoin' | 'in-call' | 'left' | 'ended' | 'removed';

const PARTICIPANT_EVENTS = [
  RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.ConnectionStateChanged,
  RoomEvent.ParticipantAttributesChanged, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ActiveSpeakersChanged,
];

function elapsed(since: number, now: number) {
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`;
}

const HEARTBEAT_MS = 30_000;

/**
 * Records attendance: while connected, tells the server every 30 s that this person is still in the
 * meeting (and once more on leaving), so hosts can see who attended and for how long.
 */
function useAttendanceHeartbeat(meetingId: string) {
  const { auth } = useServerAuth();
  const state = useConnectionState();
  const connected = state === ConnectionState.Connected;
  useEffect(() => {
    if (!connected) return;
    const beat = () => { meetingHeartbeatAction(auth, meetingId).catch(() => {}); };
    beat();
    const t = setInterval(beat, HEARTBEAT_MS);
    return () => { clearInterval(t); beat(); };
  }, [connected, meetingId]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Top bar + participants panel. Must render inside <LiveKitRoom>. */
function MeetingChrome({ meetingId, title, isHost }: { meetingId: string; title: string; isHost: boolean }) {
  const { auth } = useServerAuth();
  useAttendanceHeartbeat(meetingId);
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants({ updateOnlyOn: PARTICIPANT_EVENTS });
  const [panelOpen, setPanelOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  const [joinedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const handRaised = localParticipant.attributes?.hand === '1';
  const raised = participants.filter(p => p.attributes?.hand === '1');
  const sorted = useMemo(
    () => [...participants].sort((a, b) =>
      Number(b.isLocal) - Number(a.isLocal) || Number(b.attributes?.hand === '1') - Number(a.attributes?.hand === '1') || (a.name || '').localeCompare(b.name || '')),
    [participants],
  );

  const toggleHand = async () => {
    try { await localParticipant.setAttributes({ hand: handRaised ? '' : '1' }); }
    catch { toast.error('Could not update your hand. Please try again.'); }
  };

  const hostCall = async (fn: () => Promise<{ success: boolean; error?: string }>, ok: string) => {
    const res = await fn();
    if (res.success) toast.success(ok); else toast.error(res.error || 'Something went wrong.');
  };

  const endForAll = async () => {
    setEnding(true);
    const res = await endMeetingAction(auth, meetingId);
    setEnding(false);
    if (!res.success) toast.error(res.error); // on success the room closes and everyone is disconnected
    setConfirmEnd(false);
  };

  return (
    <>
      <div className="flex items-center justify-between gap-2 px-4 h-12 shrink-0 border-b border-white/10 bg-[#111] text-white">
        <div className="flex items-center gap-3 min-w-0">
          <Video className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-sm font-semibold truncate">{title}</span>
          <span className="text-xs text-white/60 tabular-nums shrink-0">{elapsed(joinedAt, now)}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button type="button" onClick={toggleHand} title={handRaised ? 'Lower hand' : 'Raise hand'}
            className={`h-8 px-2.5 rounded-lg text-xs flex items-center gap-1.5 ${handRaised ? 'bg-amber-400 text-black' : 'bg-white/10 hover:bg-white/20'}`}>
            <Hand className="w-3.5 h-3.5" /><span className="hidden sm:inline">{handRaised ? 'Lower hand' : 'Raise hand'}</span>
          </button>
          <button type="button" onClick={() => setPanelOpen(o => !o)} title="Participants"
            className={`relative h-8 px-2.5 rounded-lg text-xs flex items-center gap-1.5 ${panelOpen ? 'bg-white/25' : 'bg-white/10 hover:bg-white/20'}`}>
            <Users className="w-3.5 h-3.5" />{participants.length}
            {raised.length > 0 && <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-amber-400 text-black text-[10px] font-bold flex items-center justify-center">{raised.length}</span>}
          </button>
          <button type="button" title="Copy meeting link" className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center"
            onClick={() => navigator.clipboard?.writeText(window.location.href).then(() => toast.success('Meeting link copied. Only invited people can join.'))}>
            <Copy className="w-3.5 h-3.5" />
          </button>
          {isHost && (
            <>
              <button type="button" className="h-8 px-2.5 rounded-lg text-xs bg-white/10 hover:bg-white/20 hidden md:flex items-center gap-1.5"
                onClick={() => hostCall(async () => { const r = await muteParticipantsAction(auth, meetingId); return r.success ? { success: true } : r; }, 'Everyone else has been muted')}>
                <MicOff className="w-3.5 h-3.5" />Mute all
              </button>
              <button type="button" className="h-8 px-2.5 rounded-lg text-xs bg-red-600 hover:bg-red-500 flex items-center gap-1.5" onClick={() => setConfirmEnd(true)}>
                <PhoneOff className="w-3.5 h-3.5" /><span className="hidden sm:inline">End for all</span>
              </button>
            </>
          )}
        </div>
      </div>

      {panelOpen && (
        <aside className="absolute right-0 top-12 bottom-0 z-20 w-full sm:w-80 bg-[#1a1a1a] text-white border-l border-white/10 flex flex-col">
          <div className="flex items-center justify-between px-4 h-11 border-b border-white/10">
            <span className="text-sm font-semibold">People ({participants.length})</span>
            <button type="button" onClick={() => setPanelOpen(false)} className="p-1 rounded hover:bg-white/10" aria-label="Close"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-white/5">
            {sorted.map((p: Participant) => {
              const pHost = p.attributes?.host === '1';
              return (
                <div key={p.identity} className="flex items-center gap-2 px-4 py-2.5">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${p.isSpeaking ? 'ring-2 ring-emerald-400' : ''} bg-white/10`}>
                    {(p.name || '?').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium truncate">{p.name || 'Guest'}{p.isLocal ? ' (You)' : ''}</p>
                    <p className="text-[10px] text-white/50 flex items-center gap-1">
                      {pHost && <><ShieldCheck className="w-3 h-3 text-emerald-400" />Host • </>}
                      <span className="capitalize">{p.attributes?.role || 'participant'}</span>
                    </p>
                  </div>
                  {p.attributes?.hand === '1' && <Hand className="w-4 h-4 text-amber-400 shrink-0" aria-label="Hand raised" />}
                  {!p.isMicrophoneEnabled && <MicOff className="w-3.5 h-3.5 text-white/40 shrink-0" aria-label="Muted" />}
                  {isHost && !p.isLocal && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      {p.isMicrophoneEnabled && (
                        <button type="button" title="Mute" className="p-1 rounded hover:bg-white/10"
                          onClick={() => hostCall(async () => { const r = await muteParticipantsAction(auth, meetingId, p.identity); return r.success ? { success: true } : r; }, `${p.name} was muted`)}>
                          <MicOff className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button type="button" title="Remove from meeting" className="p-1 rounded hover:bg-white/10 text-red-400"
                        onClick={() => hostCall(() => removeParticipantAction(auth, meetingId, p.identity), `${p.name} was removed`)}>
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      )}

      <ConfirmDialog
        open={confirmEnd}
        title="End meeting for everyone?"
        description="All participants will be disconnected and nobody will be able to rejoin."
        confirmLabel="End meeting"
        pending={ending}
        onConfirm={endForAll}
        onClose={() => setConfirmEnd(false)}
      />
    </>
  );
}

function StatusCard({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <Card className="max-w-md mx-auto mt-16 border border-border/70">
      <CardContent className="py-10 text-center space-y-3">
        <Video className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="text-sm text-muted-foreground">{text}</p>
        <div className="flex justify-center gap-2 pt-1">{children}</div>
      </CardContent>
    </Card>
  );
}

/** Full meeting experience: device preview, then the call. */
export function MeetingRoom({ meetingId }: { meetingId: string }) {
  const { user } = useAuth();
  const section = usePathname().split('/')[1] || user?.role; // '/faculty' when an HOD works as faculty
  const { auth, ready } = useServerAuth();
  const [stage, setStage] = useState<Stage>('prejoin');
  const [choices, setChoices] = useState<LocalUserChoices | null>(null);
  const backHref = `/${section}/meetings`;

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['meetingJoin', meetingId],
    queryFn: () => getMeetingJoinAction(auth, meetingId),
    enabled: ready,
    staleTime: Infinity,
    gcTime: 0,
  });
  const join = data?.success ? data.data : null;

  const back = <Button asChild variant="outline" size="sm"><Link href={backHref}>Back to meetings</Link></Button>;

  if (isLoading || !ready) return <div className="flex items-center justify-center h-[60vh] text-sm text-muted-foreground">Preparing your meeting…</div>;
  if (!join) return <StatusCard title="Can't join this meeting" text={data && !data.success ? data.error : 'Something went wrong.'}>{back}</StatusCard>;
  if (stage === 'ended') return <StatusCard title="The meeting has ended" text="The host ended this meeting for everyone.">{back}</StatusCard>;
  if (stage === 'removed') return <StatusCard title="You were removed" text="The host removed you from this meeting.">{back}</StatusCard>;
  if (stage === 'left') {
    return (
      <StatusCard title="You left the meeting" text={join.meeting.title}>
        <Button size="sm" onClick={async () => { await refetch(); setStage('prejoin'); }}>Rejoin</Button>
        {back}
      </StatusCard>
    );
  }

  if (stage === 'prejoin' || !choices) {
    return (
      <div className="max-w-3xl mx-auto space-y-4" data-lk-theme="default">
        <div className="text-center">
          <h2 className="text-xl font-bold text-foreground">{join.meeting.title}</h2>
          <p className="text-xs text-muted-foreground mt-1">Check your camera and microphone, then join.{join.isHost ? ' You are the host.' : ''}</p>
        </div>
        <div className="rounded-2xl overflow-hidden bg-[#111] p-4 [&_.lk-prejoin]:mx-auto">
          <PreJoin
            defaults={{ username: user?.name || '', videoEnabled: true, audioEnabled: true }}
            persistUserChoices
            joinLabel={join.isHost ? 'Start meeting' : 'Join now'}
            userLabel="Your name"
            onSubmit={(values) => { setChoices(values); setStage('in-call'); }}
            onError={(e) => toast.error(`Camera or microphone problem: ${e.message}`)}
          />
        </div>
        <div className="text-center">{back}</div>
      </div>
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#111]" data-lk-theme="default">
      <LiveKitRoom
        serverUrl={join.serverUrl}
        token={join.token}
        connect
        video={choices.videoEnabled ? { deviceId: choices.videoDeviceId || undefined } : false}
        audio={choices.audioEnabled ? { deviceId: choices.audioDeviceId || undefined } : false}
        onDisconnected={(reason) => {
          if (reason === DisconnectReason.ROOM_DELETED) setStage('ended');
          else if (reason === DisconnectReason.PARTICIPANT_REMOVED) setStage('removed');
          else setStage('left');
        }}
        onError={(e) => toast.error(`Connection problem: ${e.message}`)}
        className="relative flex flex-col h-full"
      >
        <MeetingChrome meetingId={meetingId} title={join.meeting.title} isHost={join.isHost} />
        <div className="flex-1 min-h-0 relative">
          <VideoConference />
        </div>
      </LiveKitRoom>
    </div>,
    document.body,
  );
}
