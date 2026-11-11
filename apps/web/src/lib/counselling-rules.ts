/** Counselling types and selection rules. Pure logic, safe to import anywhere. */

export const canCounsel = (role: string) => role === 'hod' || role === 'faculty';

export interface RosterStudent {
  id: string;
  name: string;
  rollNumber: string;
  academicYear: number | null;
  section: string;
  counsellorId: string | null;
  counsellorName: string | null;
}

export interface Counsellee extends RosterStudent {
  unread: number;
  lastMessage: string | null;
  lastMessageAt: string | null;
}

export interface CounsellingMessage {
  id: string;
  senderId: string;
  senderRole: string;
  content: string;
  createdAt: string;
  readAt: string | null;
}

export interface ChatPartner {
  id: string;
  name: string;
  role: string;
  /** e.g. designation for staff, "4th Year • Section A • 21CS01" for a student. */
  detail: string;
  departmentName: string | null;
}

export type SelectionPlan =
  | { ok: true; add: string[]; remove: string[] }
  | { ok: false; error: string };

/**
 * Works out what to change so that the counsellor has exactly `requestedIds`.
 * `roster` must be the students of the counsellor's own department.
 */
export function planSelection(counsellorId: string, requestedIds: string[], roster: Pick<RosterStudent, 'id' | 'name' | 'counsellorId' | 'counsellorName'>[]): SelectionPlan {
  const requested = new Set(requestedIds);
  const byId = new Map(roster.map(s => [s.id, s]));

  for (const id of requested) {
    const student = byId.get(id);
    if (!student) return { ok: false, error: 'You can only select students from your own department.' };
    if (student.counsellorId && student.counsellorId !== counsellorId) {
      return { ok: false, error: `${student.name} already has a counsellor (${student.counsellorName || 'another staff member'}).` };
    }
  }

  return {
    ok: true,
    add: [...requested].filter(id => byId.get(id)?.counsellorId !== counsellorId),
    remove: roster.filter(s => s.counsellorId === counsellorId && !requested.has(s.id)).map(s => s.id),
  };
}
