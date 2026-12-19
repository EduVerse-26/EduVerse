/** Meeting types and access rules. Pure logic: the server enforces these, the UI mirrors them. */

export const canHostMeetings = (role: string) => role === 'hod' || role === 'faculty';
/** Only HODs may invite faculty; faculty meetings are for students. */
export const canInviteFaculty = (role: string) => role === 'hod';

/** Invitees can join from this long before the start. Hosts can open the room any time before it ends. */
export const EARLY_JOIN_MS = 15 * 60_000;
export const DURATIONS = [15, 30, 45, 60, 90, 120, 180];

export type FacultyInvite = 'none' | 'all' | 'selected';

export interface MeetingAudience {
  inviteFaculty: FacultyInvite;
  facultyIds: string[];
  includeStudents: boolean;
  academicYear: number | null;
  sections: string[];
}

export interface Meeting extends MeetingAudience {
  id: string;
  title: string;
  description: string;
  hostId: string;
  hostName: string;
  hostRole: string;
  departmentId: string | null;
  startsAt: string;
  endsAt: string;
  endedAt: string | null;
  createdAt: string;
  /** When "you missed this meeting" alerts went out (null = not yet). */
  missedAlertsSentAt?: string | null;
}

/** Who may see a meeting's attendance: its host, the department's HOD, or an admin. */
export function canViewAttendance(m: Pick<Meeting, 'hostId' | 'departmentId'>, v: { id: string; role: string; departmentId?: string | null }): boolean {
  if (m.hostId === v.id || v.role === 'admin') return true;
  return v.role === 'hod' && !!m.departmentId && m.departmentId === v.departmentId;
}

export type MeetingStatus = 'upcoming' | 'open' | 'ended';

export function meetingStatus(m: Pick<Meeting, 'startsAt' | 'endsAt' | 'endedAt'>, now = Date.now()): MeetingStatus {
  if (m.endedAt || now > new Date(m.endsAt).getTime()) return 'ended';
  return now >= new Date(m.startsAt).getTime() - EARLY_JOIN_MS ? 'open' : 'upcoming';
}

export type AudienceCheck = { ok: true; audience: MeetingAudience } | { ok: false; error: string };

/** Validates and normalizes who a host may invite. Unauthorized requests are rejected, not trimmed. */
export function validateAudience(role: string, a: MeetingAudience): AudienceCheck {
  if (!canHostMeetings(role)) return { ok: false, error: 'Only HODs and faculty can create meetings.' };
  const inviteFaculty: FacultyInvite = ['none', 'all', 'selected'].includes(a.inviteFaculty) ? a.inviteFaculty : 'none';
  if (inviteFaculty !== 'none' && !canInviteFaculty(role)) return { ok: false, error: 'Faculty can only create meetings with students.' };

  const facultyIds = inviteFaculty === 'selected' ? [...new Set((a.facultyIds || []).filter(Boolean))] : [];
  if (inviteFaculty === 'selected' && !facultyIds.length) return { ok: false, error: 'Select at least one faculty member.' };

  const includeStudents = !!a.includeStudents;
  const academicYear = includeStudents && a.academicYear ? Number(a.academicYear) : null;
  if (academicYear !== null && (academicYear < 1 || academicYear > 4)) return { ok: false, error: 'Choose a year between 1st and 4th.' };
  const sections = includeStudents && academicYear ? [...new Set((a.sections || []).map(s => String(s).trim().toUpperCase()).filter(Boolean))].sort() : [];

  if (inviteFaculty === 'none' && !includeStudents) return { ok: false, error: 'Choose who is invited to the meeting.' };
  return { ok: true, audience: { inviteFaculty, facultyIds, includeStudents, academicYear, sections } };
}

export interface MeetingViewer {
  id: string;
  role: string;
  departmentId?: string | null;
  academicYear?: number | null;
  section?: string | null;
}

/** Whether a user is the host or an invitee of a meeting. */
export function isInvited(m: Meeting, v: MeetingViewer): boolean {
  if (m.hostId === v.id) return true;
  if (m.departmentId && v.departmentId !== m.departmentId) return false;
  if (v.role === 'faculty') return m.inviteFaculty === 'all' || (m.inviteFaculty === 'selected' && m.facultyIds.includes(v.id));
  if (v.role === 'student') {
    if (!m.includeStudents) return false;
    if (m.academicYear && m.academicYear !== v.academicYear) return false;
    return !m.sections.length || (!!v.section && m.sections.includes(v.section.toUpperCase()));
  }
  return false;
}

export type JoinCheck = { ok: true; isHost: boolean } | { ok: false; error: string };

export function canJoin(m: Meeting, v: MeetingViewer, now = Date.now()): JoinCheck {
  if (!isInvited(m, v)) return { ok: false, error: 'You are not invited to this meeting.' };
  const isHost = m.hostId === v.id;
  const status = meetingStatus(m, now);
  if (status === 'ended') return { ok: false, error: 'This meeting has ended.' };
  if (status === 'upcoming' && !isHost) return { ok: false, error: 'This meeting has not started yet. You can join 15 minutes before the start time.' };
  return { ok: true, isHost };
}

export function audienceSummary(m: MeetingAudience, yearLabels: Record<number, string>): string {
  const parts: string[] = [];
  if (m.inviteFaculty === 'all') parts.push('All faculty');
  if (m.inviteFaculty === 'selected') parts.push(`${m.facultyIds.length} faculty`);
  if (m.includeStudents) {
    const year = m.academicYear ? yearLabels[m.academicYear] : 'All years';
    parts.push(`Students: ${year}${m.academicYear ? (m.sections.length ? ` • Sec ${m.sections.join(', ')}` : ' • All sections') : ''}`);
  }
  return parts.join(' + ');
}
