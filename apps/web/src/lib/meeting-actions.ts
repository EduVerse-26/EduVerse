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
import { getViewer, type Viewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { notifyTargetStudents, notifyUsers, removeNotifications, usersWithRoles } from './notification-store';
import {
  canHostMeetings, canInviteFaculty, canJoin, isInvited, meetingStatus, validateAudience,
  type Meeting, type MeetingAudience, type MeetingStatus,
} from './meeting-rules';

type Result<T> = { success: true; data: T } | { success: false; error: string };

const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const NOT_FOUND = 'Meeting not found.';
const MIGRATION_HINT = 'The meetings table is missing. Run packages/api/src/migrations/RUN_ALL_assessments.sql in the Supabase SQL editor.';
const VIDEO_NOT_CONFIGURED =
  'Video calling is not set up yet. Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET to apps/web/.env.local (free keys at cloud.livekit.io) and restart the server.';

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

export interface MeetingListItem extends Meeting { status: MeetingStatus; isHost: boolean }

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
  return {
    success: true,
    data: {
      videoConfigured: !!livekit(),
      meetings: all.filter(m => isInvited(m, v)).map(m => ({ ...m, status: meetingStatus(m, now), isHost: m.hostId === v.id })),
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
    data: { token: await at.toJwt(), serverUrl: lk.url, isHost: check.isHost, meeting: { ...m, status: meetingStatus(m), isHost: check.isHost } },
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
