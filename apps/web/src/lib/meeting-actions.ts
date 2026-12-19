'use server';

/**
 * Meeting server actions. Identity, role, department, year and section come from the verified login.
 * Video runs on LiveKit (env: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET); a join token is only
 * issued after the server checks the user is the host or an invitee.
 * Table: packages/api/src/migrations/create_meetings_table.sql
 */

import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockFaculty } from '@eduverse/api/src/mock-data';
import { getTargetRoster } from './exam-grant-store';
import { getViewer, type Viewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { notifyTargetStudents, notifyUsers, removeNotifications, usersWithRoles } from './notification-store';
import {
  canHostMeetings, canInviteFaculty, canJoin, canViewAttendance, isInvited, meetingStatus, validateAudience,
  type Meeting, type MeetingAudience, type MeetingStatus,
} from './meeting-rules';

type Result<T> = { success: true; data: T } | { success: false; error: string };

const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const NOT_FOUND = 'Meeting not found.';
const MIGRATION_HINT = 'The meetings table is missing. Run packages/api/src/migrations/RUN_ALL_assessments.sql in the Supabase SQL editor.';
const VIDEO_NOT_CONFIGURED =
  'Video calling is not set up yet. Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET to .env.local (project root) (free keys at cloud.livekit.io) and restart the server.';

const localMeetings: Meeting[] = []; // local development only (no Supabase)

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }
const dbError = (e: { code?: string; message?: string }) =>
  ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e.code || '') || /does not exist|could not find the/i.test(e.message || '') ? MIGRATION_HINT : e.message || 'Database error';

const env = (k: string) => (process.env[k] || '').trim().replace(/^["']|["']$/g, '');
function livekit() {
  const url = env('LIVEKIT_URL'), key = env('LIVEKIT_API_KEY'), secret = env('LIVEKIT_API_SECRET');
  return url && key && secret ? { url, key, secret } : null;
}
function roomService() {
  const lk = livekit();
  return lk ? new RoomServiceClient(lk.url.replace(/^ws/, 'http'), lk.key, lk.secret) : null;
}

function rowToMeeting(r: any): Meeting {
  return {
    id: r.id, title: r.title, description: r.description || '', hostId: r.host_id, hostName: r.host_name || 'Host', hostRole: r.host_role,
    departmentId: r.department_id || null, startsAt: r.starts_at, endsAt: r.ends_at, endedAt: r.ended_at || null, createdAt: r.created_at,
    missedAlertsSentAt: r.missed_alerts_sent_at || null,
    inviteFaculty: r.invite_faculty || 'none', facultyIds: r.faculty_ids || [], includeStudents: !!r.include_students,
    academicYear: r.academic_year ?? null, sections: r.sections || [],
  };
}

async function loadMeeting(id: string): Promise<Meeting | null> {
  const supabase = db();
  if (!supabase) return localMeetings.find(m => m.id === id) || null;
  const { data } = await supabase.from('meetings').select('*').eq('id', id).maybeSingle();
  return data ? rowToMeeting(data) : null;
}

/** Faculty of the viewer's department (for HODs inviting specific faculty). */
async function departmentFaculty(v: Viewer): Promise<{ id: string; name: string }[]> {
  const supabase = db();
  if (!supabase) return mockFaculty.filter(f => !v.departmentId || f.departmentId === v.departmentId).map(f => ({ id: f.userId, name: f.name }));
  if (!v.departmentId) return [];
  const { data } = await supabase.from('profiles').select('id, full_name').eq('role', 'faculty').eq('department_id', v.departmentId).order('full_name');
  return (data || []).map((p: any) => ({ id: p.id, name: p.full_name || 'Faculty' }));
}

export interface MeetingFormOptions {
  canInviteFaculty: boolean;
  faculty: { id: string; name: string }[];
  videoConfigured: boolean;
}

export async function getMeetingFormAction(auth: Auth): Promise<Result<MeetingFormOptions>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (!canHostMeetings(v.role)) return { success: false, error: 'Only HODs and faculty can create meetings.' };
  return {
    success: true,
    data: { canInviteFaculty: canInviteFaculty(v.role), faculty: canInviteFaculty(v.role) ? await departmentFaculty(v) : [], videoConfigured: !!livekit() },
  };
}

export interface MeetingListItem extends Meeting {
  status: MeetingStatus;
  isHost: boolean;
  /** Invited (or host), so may join. An HOD also sees other department meetings, view-only. */
  isInvitee: boolean;
  canViewAttendance: boolean;
  /** Seconds the viewer spent in this meeting (null = never joined). Not set for the host. */
  myAttendedSeconds: number | null;
}

/** Meetings the viewer hosts or is invited to. */
export async function listMeetingsAction(auth: Auth): Promise<Result<{ meetings: MeetingListItem[]; videoConfigured: boolean }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };

  let all: Meeting[];
  const supabase = db();
  if (supabase) {
    // Hosted by me, or in my department (invitations are always department-scoped)
    let q = supabase.from('meetings').select('*').order('starts_at', { ascending: false }).limit(300);
    q = v.departmentId ? q.or(`host_id.eq.${v.id},department_id.eq.${v.departmentId}`) : q.eq('host_id', v.id);
    const { data, error } = await q;
    if (error) return { success: false, error: dbError(error) };
    all = (data || []).map(rowToMeeting);
  } else {
    all = [...localMeetings];
  }

  const now = Date.now();
  const visible = all.filter(m => isInvited(m, v) || canViewAttendance(m, v));

  // Send any pending "you missed it" alerts for meetings that have finished (a few per call)
  const pending = visible.filter(m => meetingStatus(m, now) === 'ended' && !m.missedAlertsSentAt && now - new Date(m.endsAt).getTime() < 7 * 86_400_000);
  await Promise.all(pending.slice(0, 3).map(sendMissedAlerts));

  const mine = await myAttendance(v.id, visible.filter(m => m.hostId !== v.id).map(m => m.id));
  return {
    success: true,
    data: {
      videoConfigured: !!livekit(),
      meetings: visible.map(m => ({
        ...m,
        status: meetingStatus(m, now),
        isHost: m.hostId === v.id,
        isInvitee: isInvited(m, v),
        canViewAttendance: canViewAttendance(m, v),
        myAttendedSeconds: m.hostId === v.id ? null : mine.get(m.id) ?? null,
      })),
    },
  };
}

export interface SaveMeetingInput extends MeetingAudience {
  id?: string;
  title: string;
  description?: string;
  startsAt: string;
  durationMinutes: number;
}

async function notifyInvitees(m: Meeting) {
  const notice = {
    key: `meeting:${m.id}`, title: `Meeting: ${m.title}`, category: 'meeting',
    message: `${m.hostName} • ${new Date(m.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}`,
    link: (role: string | undefined) => `/${role || 'student'}/meetings`,
  };
  if (m.inviteFaculty === 'all') await notifyUsers((await usersWithRoles(['faculty'], m.departmentId)).filter(u => u.id !== m.hostId), notice);
  if (m.inviteFaculty === 'selected') await notifyUsers(m.facultyIds.map(id => ({ id, role: 'faculty' })), notice);
  if (m.includeStudents) {
    await notifyTargetStudents({ academicYear: m.academicYear ?? undefined, sections: m.sections, departmentId: m.departmentId ?? undefined }, notice);
  }
}

/** Creates a meeting, or updates one the viewer hosts. */
export async function saveMeetingAction(auth: Auth, input: SaveMeetingInput): Promise<Result<Meeting>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };

  const check = validateAudience(v.role, input);
  if (!check.ok) return { success: false, error: check.error };
  const audience = check.audience;

  const title = (input.title || '').trim();
  if (title.length < 3 || title.length > 150) return { success: false, error: 'Title must be between 3 and 150 characters.' };
  const description = (input.description || '').trim().slice(0, 2000);
  const start = new Date(input.startsAt);
  if (isNaN(start.getTime())) return { success: false, error: 'Choose a valid start time.' };
  const minutes = Math.round(Number(input.durationMinutes));
  if (!(minutes >= 5 && minutes <= 480)) return { success: false, error: 'Duration must be between 5 minutes and 8 hours.' };
  const end = new Date(start.getTime() + minutes * 60_000);
  if (end.getTime() < Date.now()) return { success: false, error: 'That meeting would already be over. Choose a later time.' };
  if (!v.departmentId && db()) return { success: false, error: 'Your account has no department.' };

  if (audience.inviteFaculty === 'selected') {
    const allowed = new Set((await departmentFaculty(v)).map(f => f.id));
    if (!audience.facultyIds.every(id => allowed.has(id))) return { success: false, error: 'You can only invite faculty from your department.' };
  }

  let existing: Meeting | null = null;
  if (input.id) {
    existing = await loadMeeting(input.id);
    if (!existing || existing.hostId !== v.id) return { success: false, error: NOT_FOUND };
    if (existing.endedAt) return { success: false, error: 'This meeting has ended and can no longer be edited.' };
  }

  const fields = {
    title, description, starts_at: start.toISOString(), ends_at: end.toISOString(),
    invite_faculty: audience.inviteFaculty, faculty_ids: audience.facultyIds, include_students: audience.includeStudents,
    academic_year: audience.academicYear, sections: audience.sections, updated_at: new Date().toISOString(),
  };

  let saved: Meeting;
  const supabase = db();
  if (supabase) {
    const { data, error } = existing
      ? await supabase.from('meetings').update(fields).eq('id', existing.id).eq('host_id', v.id).select().single()
      : await supabase.from('meetings').insert({ ...fields, host_id: v.id, host_name: v.name, host_role: v.role, department_id: v.departmentId || null }).select().single();
    if (error) return { success: false, error: dbError(error) };
    saved = rowToMeeting(data);
  } else {
    saved = {
      id: existing?.id || `mtg-${Date.now().toString(36)}`, title, description, hostId: v.id, hostName: v.name, hostRole: v.role,
      departmentId: v.departmentId || null, startsAt: fields.starts_at, endsAt: fields.ends_at, endedAt: null,
      createdAt: existing?.createdAt || new Date().toISOString(), ...audience,
    };
    if (existing) localMeetings[localMeetings.findIndex(m => m.id === existing!.id)] = saved;
    else localMeetings.unshift(saved);
  }

  await notifyInvitees(saved); // new invitees only: each person is notified once per meeting
  return { success: true, data: saved };
}

/** Host: cancel (delete) a meeting. */
export async function cancelMeetingAction(auth: Auth, id: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const m = await loadMeeting(id);
  if (!m || m.hostId !== v.id) return { success: false, error: NOT_FOUND };

  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('meetings').delete().eq('id', id).eq('host_id', v.id);
    if (error) return { success: false, error: dbError(error) };
  } else {
    localMeetings.splice(localMeetings.findIndex(x => x.id === id), 1);
  }
  await removeNotifications(`meeting:${id}`);
  await roomService()?.deleteRoom(id).catch(() => {});
  return { success: true, data: null };
}

/** Host: end the meeting for everyone (disconnects all participants). */
export async function endMeetingAction(auth: Auth, id: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const m = await loadMeeting(id);
  if (!m || m.hostId !== v.id) return { success: false, error: NOT_FOUND };

  const endedAt = new Date().toISOString();
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('meetings').update({ ended_at: endedAt, updated_at: endedAt }).eq('id', id).eq('host_id', v.id);
    if (error) return { success: false, error: dbError(error) };
  } else {
    m.endedAt = endedAt;
  }
  await roomService()?.deleteRoom(id).catch(() => {}); // room may not exist if nobody joined
  await sendMissedAlerts({ ...m, endedAt });
  return { success: true, data: null };
}

export interface JoinInfo { token: string; serverUrl: string; isHost: boolean; meeting: MeetingListItem }

/** Issues a LiveKit token after checking the viewer may join right now. */
export async function getMeetingJoinAction(auth: Auth, id: string): Promise<Result<JoinInfo>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const m = await loadMeeting(id);
  if (!m) return { success: false, error: NOT_FOUND };
  const check = canJoin(m, v);
  if (!check.ok) return { success: false, error: check.error };
  const lk = livekit();
  if (!lk) return { success: false, error: VIDEO_NOT_CONFIGURED };

  const at = new AccessToken(lk.key, lk.secret, {
    identity: v.id,
    name: v.name,
    ttl: '6h',
    attributes: { role: v.role, host: check.isHost ? '1' : '' },
  });
  at.addGrant({
    room: m.id, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true,
    canUpdateOwnMetadata: true, // raise hand
    roomAdmin: check.isHost,
  });
  return {
    success: true,
    data: {
      token: await at.toJwt(), serverUrl: lk.url, isHost: check.isHost,
      meeting: { ...m, status: meetingStatus(m), isHost: check.isHost, isInvitee: true, canViewAttendance: canViewAttendance(m, v), myAttendedSeconds: null },
    },
  };
}

async function hostRoom(auth: Auth, meetingId: string): Promise<Result<RoomServiceClient>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const m = await loadMeeting(meetingId);
  if (!m || m.hostId !== v.id) return { success: false, error: 'Only the host can do that.' };
  const rs = roomService();
  if (!rs) return { success: false, error: VIDEO_NOT_CONFIGURED };
  return { success: true, data: rs };
}

/** Host: remove a participant from the call. */
export async function removeParticipantAction(auth: Auth, meetingId: string, identity: string): Promise<Result<null>> {
  const r = await hostRoom(auth, meetingId);
  if (!r.success) return r;
  try { await r.data.removeParticipant(meetingId, identity); return { success: true, data: null }; }
  catch (e: any) { return { success: false, error: e?.message || 'Could not remove the participant.' }; }
}

/** Host: mute one participant's microphone, or everyone's (except the host) when `identity` is omitted. */
export async function muteParticipantsAction(auth: Auth, meetingId: string, identity?: string): Promise<Result<{ muted: number }>> {
  const r = await hostRoom(auth, meetingId);
  if (!r.success) return r;
  const v = await getViewer(auth.token, auth.local);
  try {
    const participants = await r.data.listParticipants(meetingId);
    let muted = 0;
    for (const p of participants) {
      if (p.identity === v?.id || (identity && p.identity !== identity)) continue;
      for (const t of p.tracks) {
        if (t.source === TrackSource.MICROPHONE && !t.muted) { await r.data.mutePublishedTrack(meetingId, p.identity, t.sid, true); muted++; }
      }
    }
    return { success: true, data: { muted } };
  } catch (e: any) {
    return { success: false, error: e?.message || 'Could not mute.' };
  }
}

// ============================================================
// Attendance: who joined each meeting and for how long.
// While in a call the browser reports every 30 s; the server adds up the time between reports.
// Table: packages/api/src/migrations/create_meeting_attendance.sql
// ============================================================

const ATTENDANCE_MIGRATION_HINT = 'Meeting attendance is not set up yet. Run packages/api/src/migrations/create_meeting_attendance.sql in the Supabase SQL editor.';
/** A longer silence than this means the person left and came back (a new join). */
const HEARTBEAT_GAP_MS = 90_000;

interface AttendanceRow {
  meetingId: string; userId: string; userName: string; userRole: string;
  firstJoinedAt: string; lastSeenAt: string; totalSeconds: number; joinCount: number;
}
const localAttendance: AttendanceRow[] = []; // local development only (no Supabase)

function rowToAttendance(r: any): AttendanceRow {
  return {
    meetingId: r.meeting_id, userId: r.user_id, userName: r.user_name || '', userRole: r.user_role || '',
    firstJoinedAt: r.first_joined_at, lastSeenAt: r.last_seen_at, totalSeconds: Number(r.total_seconds) || 0, joinCount: Number(r.join_count) || 1,
  };
}

async function loadAttendance(meetingId: string): Promise<AttendanceRow[] | { error: string }> {
  const supabase = db();
  if (!supabase) return localAttendance.filter(a => a.meetingId === meetingId);
  const { data, error } = await supabase.from('meeting_attendance').select('*').eq('meeting_id', meetingId);
  if (error) return { error: dbError(error) === MIGRATION_HINT ? ATTENDANCE_MIGRATION_HINT : dbError(error) };
  return (data || []).map(rowToAttendance);
}

/** Seconds the user spent in each of these meetings. */
async function myAttendance(userId: string, meetingIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!meetingIds.length) return out;
  const supabase = db();
  if (!supabase) {
    localAttendance.filter(a => a.userId === userId && meetingIds.includes(a.meetingId)).forEach(a => out.set(a.meetingId, a.totalSeconds));
    return out;
  }
  const { data } = await supabase.from('meeting_attendance').select('meeting_id, total_seconds').eq('user_id', userId).in('meeting_id', meetingIds);
  (data || []).forEach((r: any) => out.set(r.meeting_id, Number(r.total_seconds) || 0));
  return out;
}

/** Participant in a call: "I am still here". Adds the time since the last report. */
export async function meetingHeartbeatAction(auth: Auth, meetingId: string): Promise<Result<{ totalSeconds: number }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const m = await loadMeeting(meetingId);
  if (!m || !isInvited(m, v)) return { success: false, error: NOT_FOUND };
  if (meetingStatus(m) === 'ended') return { success: false, error: 'This meeting has ended.' };

  const now = new Date();
  const update = (prev: AttendanceRow | undefined) => {
    if (!prev) return { totalSeconds: 0, joinCount: 1, firstJoinedAt: now.toISOString() };
    const gap = now.getTime() - new Date(prev.lastSeenAt).getTime();
    const continuing = gap >= 0 && gap <= HEARTBEAT_GAP_MS;
    return {
      totalSeconds: prev.totalSeconds + (continuing ? Math.round(gap / 1000) : 0),
      joinCount: prev.joinCount + (continuing ? 0 : 1),
      firstJoinedAt: prev.firstJoinedAt,
    };
  };

  const supabase = db();
  if (!supabase) {
    const prev = localAttendance.find(a => a.meetingId === meetingId && a.userId === v.id);
    const next = update(prev);
    if (prev) Object.assign(prev, next, { lastSeenAt: now.toISOString() });
    else localAttendance.push({ meetingId, userId: v.id, userName: v.name, userRole: v.role, lastSeenAt: now.toISOString(), ...next });
    return { success: true, data: { totalSeconds: next.totalSeconds } };
  }

  const { data: prevRow, error: readErr } = await supabase.from('meeting_attendance').select('*').eq('meeting_id', meetingId).eq('user_id', v.id).maybeSingle();
  if (readErr) return { success: false, error: dbError(readErr) === MIGRATION_HINT ? ATTENDANCE_MIGRATION_HINT : dbError(readErr) };
  const next = update(prevRow ? rowToAttendance(prevRow) : undefined);
  const { error } = await supabase.from('meeting_attendance').upsert({
    meeting_id: meetingId, user_id: v.id, user_name: v.name, user_role: v.role,
    first_joined_at: next.firstJoinedAt, last_seen_at: now.toISOString(), total_seconds: next.totalSeconds, join_count: next.joinCount,
  }, { onConflict: 'meeting_id,user_id' });
  if (error) return { success: false, error: dbError(error) };
  return { success: true, data: { totalSeconds: next.totalSeconds } };
}

export interface MeetingInvitee { id: string; name: string; role: string; detail: string }

/** Everyone invited to a meeting (not the host). */
async function meetingInvitees(m: Meeting): Promise<MeetingInvitee[]> {
  const list: MeetingInvitee[] = [];
  const supabase = db();
  if (m.inviteFaculty !== 'none') {
    if (supabase) {
      let q = supabase.from('profiles').select('id, full_name, designation').eq('role', 'faculty');
      q = m.inviteFaculty === 'all' ? q.eq('department_id', m.departmentId) : q.in('id', m.facultyIds);
      const { data } = await q.order('full_name');
      (data || []).forEach((p: any) => list.push({ id: p.id, name: p.full_name || 'Faculty', role: 'faculty', detail: p.designation || 'Faculty' }));
    } else {
      mockFaculty
        .filter(f => m.inviteFaculty === 'all' ? (!m.departmentId || f.departmentId === m.departmentId) : m.facultyIds.includes(f.userId))
        .forEach(f => list.push({ id: f.userId, name: f.name, role: 'faculty', detail: f.designation }));
    }
  }
  if (m.includeStudents) {
    const students = await getTargetRoster({ academicYear: m.academicYear ?? undefined, sections: m.sections, departmentId: m.departmentId ?? undefined });
    students.forEach(s => list.push({ id: s.id, name: s.name, role: 'student', detail: [s.rollNumber, s.section && `Sec ${s.section}`].filter(Boolean).join(' • ') }));
  }
  return [...new Map(list.filter(i => i.id !== m.hostId).map(i => [i.id, i])).values()];
}

export interface AttendedEntry extends MeetingInvitee {
  totalSeconds: number; joinCount: number; firstJoinedAt: string; lastSeenAt: string; invited: boolean;
}
export interface MeetingAttendanceReport {
  meeting: { id: string; title: string; startsAt: string; endsAt: string; hostName: string; status: MeetingStatus };
  invitedCount: number;
  attended: AttendedEntry[];
  /** Invited but never joined (while the meeting is open: not joined yet). */
  missed: MeetingInvitee[];
}

/** Host / department HOD / admin: who attended (and for how long) and who missed it. */
export async function getMeetingAttendanceAction(auth: Auth, meetingId: string): Promise<Result<MeetingAttendanceReport>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const m = await loadMeeting(meetingId);
  if (!m || !canViewAttendance(m, v)) return { success: false, error: NOT_FOUND };

  const [rows, invitees] = await Promise.all([loadAttendance(meetingId), meetingInvitees(m)]);
  if ('error' in rows) return { success: false, error: rows.error };

  const status = meetingStatus(m);
  if (status === 'ended' && !m.missedAlertsSentAt) await sendMissedAlerts(m);

  const byId = new Map(invitees.map(i => [i.id, i]));
  const attended: AttendedEntry[] = rows
    .filter(r => r.userId !== m.hostId)
    .map(r => {
      const i = byId.get(r.userId);
      return {
        id: r.userId, name: i?.name || r.userName || 'Participant', role: i?.role || r.userRole, detail: i?.detail || '',
        totalSeconds: r.totalSeconds, joinCount: r.joinCount, firstJoinedAt: r.firstJoinedAt, lastSeenAt: r.lastSeenAt, invited: !!i,
      };
    })
    .sort((a, b) => b.totalSeconds - a.totalSeconds || a.name.localeCompare(b.name));
  const joined = new Set(rows.map(r => r.userId));
  const missed = invitees.filter(i => !joined.has(i.id)).sort((a, b) => a.role.localeCompare(b.role) || a.detail.localeCompare(b.detail) || a.name.localeCompare(b.name));

  return {
    success: true,
    data: {
      meeting: { id: m.id, title: m.title, startsAt: m.startsAt, endsAt: m.endsAt, hostName: m.hostName, status },
      invitedCount: invitees.length,
      attended,
      missed,
    },
  };
}

/** Once a meeting is over: tell every invited student who never joined that they missed it. Runs once per meeting. */
async function sendMissedAlerts(m: Meeting) {
  try {
    const sentAt = new Date().toISOString();
    const supabase = db();
    if (supabase) {
      // Claim the job first so two requests never send it twice
      const { data, error } = await supabase.from('meetings').update({ missed_alerts_sent_at: sentAt })
        .eq('id', m.id).is('missed_alerts_sent_at', null).select('id');
      if (error || !data?.length) return; // already sent, or the migration has not been run
    } else {
      const local = localMeetings.find(x => x.id === m.id);
      if (!local || local.missedAlertsSentAt) return;
      local.missedAlertsSentAt = sentAt;
    }
    m.missedAlertsSentAt = sentAt;
    if (!m.includeStudents) return;

    const rows = await loadAttendance(m.id);
    if ('error' in rows) return;
    const joined = new Set(rows.map(r => r.userId));
    const missed = (await meetingInvitees(m)).filter(i => i.role === 'student' && !joined.has(i.id));
    const when = new Date(m.startsAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    await notifyUsers(missed.map(s => ({ id: s.id, role: 'student' })), {
      key: `meeting-missed:${m.id}`, title: 'You missed a meeting', category: 'meeting',
      message: `${m.title} • ${m.hostName} • ${when}. Please contact ${m.hostName} if you could not attend.`,
      link: '/student/meetings',
    });
  } catch (err) {
    console.error('[meetings] Could not send missed-meeting alerts:', err);
  }
}
