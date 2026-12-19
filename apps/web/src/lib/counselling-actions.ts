'use server';

/**
 * Counselling server actions. Identity always comes from the verified login. A chat can only be
 * read or written by the student and the counsellor currently assigned to them.
 * Tables: packages/api/src/migrations/create_counselling_tables.sql
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockStudents, mockDepartments, mockFaculty } from '@eduverse/api/src/mock-data';
import { getViewer, type Viewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { markNotificationKeyRead, notifyUsers, removeNotifications } from './notification-store';
import { YEAR_LABELS } from './resource-audience';
import {
  canCounsel, planSelection, type ChatPartner, type Counsellee, type CounsellingMessage, type RosterStudent,
} from './counselling-rules';

type Result<T> = { success: true; data: T } | { success: false; error: string };

const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const NOT_ALLOWED = 'Only HODs and faculty can manage counselling students.';
const NOT_YOUR_STUDENT = 'This student is not assigned to you.';
const MIGRATION_HINT = 'The counselling tables are missing. Run packages/api/src/migrations/RUN_ALL_assessments.sql in the Supabase SQL editor.';
const MAX_MESSAGE = 4000;
const THREAD_LIMIT = 500;

interface AssignmentRow { counsellorId: string; counsellorName: string; counsellorRole: string; studentId: string }

// Local development only (no Supabase)
const localAssignments: AssignmentRow[] = [];
const localMessages: (CounsellingMessage & { studentId: string; counsellorId: string })[] = [];

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }
const dbError = (e: { code?: string; message?: string }) =>
  ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e.code || '') || /does not exist|could not find the/i.test(e.message || '')
    ? MIGRATION_HINT
    : e.message || 'Database error';

const chatKey = (studentId: string, counsellorId: string) => `chat:${studentId}:${counsellorId}`;
const assignedKey = (studentId: string, counsellorId: string) => `counselling:${studentId}:${counsellorId}`;

/** Tell newly selected students who their counsellor is; withdraw it for removed ones. */
async function syncSelectionNotifications(v: Viewer, add: string[], remove: string[]) {
  await Promise.all([
    ...add.map(id => notifyUsers([{ id, role: 'student' }], {
      key: assignedKey(id, v.id), title: 'Counsellor assigned', message: `${v.name} is now your counsellor. You can chat with them here.`, category: 'counselling', link: '/student/counseling',
    })),
    ...remove.map(id => removeNotifications(assignedKey(id, v.id))),
  ]);
}

const toRoster = (s: Omit<RosterStudent, 'counsellorId' | 'counsellorName'>, a?: AssignmentRow): RosterStudent => ({
  ...s, counsellorId: a?.counsellorId ?? null, counsellorName: a?.counsellorName ?? null,
});

function rowToMessage(r: any): CounsellingMessage {
  return { id: r.id, senderId: r.sender_id, senderRole: r.sender_role, content: r.content, createdAt: r.created_at, readAt: r.read_at || null };
}

/** Students of the viewer's department with their current counsellor. */
async function loadRoster(v: Viewer): Promise<Result<RosterStudent[]>> {
  const supabase = db();
  if (!supabase) {
    const data = mockStudents
      .filter(s => !v.departmentId || s.departmentId === v.departmentId)
      .map(s => toRoster(
        { id: s.userId, name: s.name, rollNumber: s.rollNumber, academicYear: Math.ceil(s.semester / 2), section: s.section },
        localAssignments.find(a => a.studentId === s.userId),
      ));
    return { success: true, data };
  }
  if (!v.departmentId) return { success: false, error: 'Your account has no department.' };

  const { data: students, error } = await supabase.from('profiles')
    .select('id, full_name, roll_number, academic_year, section')
    .eq('role', 'student').eq('department_id', v.departmentId).order('roll_number');
  if (error) return { success: false, error: dbError(error) };
  if (!students?.length) return { success: true, data: [] };

  const { data: rows, error: aErr } = await supabase.from('counselling_assignments')
    .select('counsellor_id, counsellor_name, counsellor_role, student_id')
    .in('student_id', students.map((s: any) => s.id));
  if (aErr) return { success: false, error: dbError(aErr) };

  // Assignments whose counsellor account was deleted would lock those students forever: release them.
  let live = rows || [];
  const counsellorIds = [...new Set(live.map((r: any) => r.counsellor_id))];
  if (counsellorIds.length) {
    const { data: staff } = await supabase.from('profiles').select('id').in('id', counsellorIds);
    if (staff) {
      const existing = new Set(staff.map((s: any) => s.id));
      const orphaned = counsellorIds.filter(id => !existing.has(id));
      if (orphaned.length) {
        await supabase.from('counselling_assignments').delete().in('counsellor_id', orphaned);
        live = live.filter((r: any) => existing.has(r.counsellor_id));
      }
    }
  }

  const byStudent = new Map<string, AssignmentRow>(live.map((r: any) => [r.student_id, {
    counsellorId: r.counsellor_id, counsellorName: r.counsellor_name || 'Staff', counsellorRole: r.counsellor_role, studentId: r.student_id,
  }]));
  return {
    success: true,
    data: students.map((s: any) => toRoster(
      { id: s.id, name: s.full_name || 'Student', rollNumber: s.roll_number || '', academicYear: s.academic_year ? Number(s.academic_year) : null, section: String(s.section || '').toUpperCase() },
      byStudent.get(s.id),
    )),
  };
}

/** HOD / Faculty: every student in their department, for the year-wise picker. */
export async function getCounsellingRosterAction(auth: Auth): Promise<Result<RosterStudent[]>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (!canCounsel(v.role)) return { success: false, error: NOT_ALLOWED };
  return loadRoster(v);
}

/** HOD / Faculty: make `studentIds` exactly the students they counsel. */
export async function setCounselleesAction(auth: Auth, studentIds: string[]): Promise<Result<{ added: number; removed: number }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (!canCounsel(v.role)) return { success: false, error: NOT_ALLOWED };
  if (!Array.isArray(studentIds) || studentIds.length > 2000) return { success: false, error: 'Invalid selection.' };

  const roster = await loadRoster(v);
  if (!roster.success) return roster;
  const plan = planSelection(v.id, studentIds, roster.data);
  if (!plan.ok) return { success: false, error: plan.error };

  const supabase = db();
  if (!supabase) {
    plan.add.forEach(studentId => localAssignments.push({ counsellorId: v.id, counsellorName: v.name, counsellorRole: v.role, studentId }));
    for (let i = localAssignments.length - 1; i >= 0; i--) {
      if (localAssignments[i].counsellorId === v.id && plan.remove.includes(localAssignments[i].studentId)) localAssignments.splice(i, 1);
    }
    await syncSelectionNotifications(v, plan.add, plan.remove);
    return { success: true, data: { added: plan.add.length, removed: plan.remove.length } };
  }

  if (plan.add.length) {
    const { error } = await supabase.from('counselling_assignments').insert(plan.add.map(student_id => ({
      student_id, counsellor_id: v.id, counsellor_name: v.name, counsellor_role: v.role, department_id: v.departmentId || null,
    })));
    if (error) {
      // UNIQUE(student_id): another counsellor picked one of them at the same moment
      if (error.code === '23505') return { success: false, error: 'One of these students was just selected by another counsellor. Reopen the list and try again.' };
      return { success: false, error: dbError(error) };
    }
  }
  if (plan.remove.length) {
    const { error } = await supabase.from('counselling_assignments').delete().eq('counsellor_id', v.id).in('student_id', plan.remove);
    if (error) return { success: false, error: dbError(error) };
  }
  await syncSelectionNotifications(v, plan.add, plan.remove);
  return { success: true, data: { added: plan.add.length, removed: plan.remove.length } };
}

/** HOD / Faculty: their students with the latest message and unread count. */
export async function listCounselleesAction(auth: Auth): Promise<Result<Counsellee[]>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (!canCounsel(v.role)) return { success: false, error: NOT_ALLOWED };

  const roster = await loadRoster(v);
  if (!roster.success) return roster;
  const mine = roster.data.filter(s => s.counsellorId === v.id);
  if (!mine.length) return { success: true, data: [] };

  const supabase = db();
  let recent: { studentId: string; senderId: string; content: string; createdAt: string; readAt: string | null }[];
  if (supabase) {
    const { data, error } = await supabase.from('counselling_messages')
      .select('student_id, sender_id, content, created_at, read_at')
      .eq('counsellor_id', v.id).in('student_id', mine.map(s => s.id))
      .order('created_at', { ascending: false }).limit(3000);
    if (error) return { success: false, error: dbError(error) };
    recent = (data || []).map((r: any) => ({ studentId: r.student_id, senderId: r.sender_id, content: r.content, createdAt: r.created_at, readAt: r.read_at }));
  } else {
    recent = localMessages.filter(m => m.counsellorId === v.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  return {
    success: true,
    data: mine.map(s => {
      const msgs = recent.filter(m => m.studentId === s.id);
      return {
        ...s,
        unread: msgs.filter(m => m.senderId !== v.id && !m.readAt).length,
        lastMessage: msgs[0]?.content ?? null,
        lastMessageAt: msgs[0]?.createdAt ?? null,
      };
    }),
  };
}

/** Finds the conversation the viewer may access: (student, counsellor), or null if there is none. */
async function resolveThread(v: Viewer, studentId?: string): Promise<Result<{ studentId: string; counsellorId: string; counsellorRole: string } | null>> {
  const supabase = db();
  const findByStudent = async (id: string): Promise<AssignmentRow | null | { error: string }> => {
    if (!supabase) return localAssignments.find(a => a.studentId === id) || null;
    const { data, error } = await supabase.from('counselling_assignments').select('counsellor_id, counsellor_name, counsellor_role, student_id').eq('student_id', id).maybeSingle();
    if (error) return { error: dbError(error) };
    return data ? { counsellorId: data.counsellor_id, counsellorName: data.counsellor_name, counsellorRole: data.counsellor_role, studentId: data.student_id } : null;
  };

  if (v.role === 'student') {
    const a = await findByStudent(v.id);
    if (a && 'error' in a) return { success: false, error: a.error };
    return { success: true, data: a ? { studentId: v.id, counsellorId: a.counsellorId, counsellorRole: a.counsellorRole } : null };
  }
  if (!canCounsel(v.role) || !studentId) return { success: false, error: NOT_ALLOWED };
  const a = await findByStudent(studentId);
  if (a && 'error' in a) return { success: false, error: a.error };
  if (!a || a.counsellorId !== v.id) return { success: false, error: NOT_YOUR_STUDENT };
  return { success: true, data: { studentId, counsellorId: v.id, counsellorRole: v.role } };
}

async function loadPartner(id: string): Promise<ChatPartner | null> {
  const supabase = db();
  if (!supabase) {
    const stu = mockStudents.find(s => s.userId === id);
    if (stu) return { id, name: stu.name, role: 'student', detail: `${YEAR_LABELS[Math.ceil(stu.semester / 2)]} • Section ${stu.section} • ${stu.rollNumber}`, departmentName: stu.departmentName };
    const fac = mockFaculty.find(f => f.userId === id);
    return fac ? { id, name: fac.name, role: 'faculty', detail: fac.designation, departmentName: mockDepartments.find(d => d.id === fac.departmentId)?.name || null } : null;
  }
  const { data: p } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
  if (!p) return null;
  let departmentName: string | null = null;
  if (p.department_id) departmentName = (await supabase.from('departments').select('name').eq('id', p.department_id).maybeSingle()).data?.name || null;
  const detail = p.role === 'student'
    ? [p.academic_year ? YEAR_LABELS[Number(p.academic_year)] : '', p.section ? `Section ${p.section}` : '', p.roll_number || ''].filter(Boolean).join(' • ')
    : p.designation || (p.role === 'hod' ? 'Head of Department' : 'Faculty');
  return { id: p.id, name: p.full_name || 'User', role: p.role, detail, departmentName };
}

/** Messages of a conversation. Also marks the other person's messages as read. */
export async function getCounsellingThreadAction(auth: Auth, studentId?: string): Promise<Result<{ partner: ChatPartner | null; messages: CounsellingMessage[]; markedRead: boolean }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const thread = await resolveThread(v, studentId);
  if (!thread.success) return thread;
  if (!thread.data) return { success: true, data: { partner: null, messages: [], markedRead: false } };
  const { studentId: sid, counsellorId } = thread.data;
  const partner = await loadPartner(v.id === sid ? counsellorId : sid);

  const supabase = db();
  if (!supabase) {
    const all = localMessages.filter(m => m.studentId === sid && m.counsellorId === counsellorId);
    const unread = all.filter(m => m.senderId !== v.id && !m.readAt);
    unread.forEach(m => { m.readAt = new Date().toISOString(); });
    if (unread.length) await markNotificationKeyRead(v.id, chatKey(sid, counsellorId));
    return { success: true, data: { partner, messages: all.slice(-THREAD_LIMIT), markedRead: unread.length > 0 } };
  }

  const { data, error } = await supabase.from('counselling_messages').select('*')
    .eq('student_id', sid).eq('counsellor_id', counsellorId)
    .order('created_at', { ascending: false }).limit(THREAD_LIMIT);
  if (error) return { success: false, error: dbError(error) };
  const messages = (data || []).map(rowToMessage).reverse();

  const hasUnread = messages.some((m: CounsellingMessage) => m.senderId !== v.id && !m.readAt);
  if (hasUnread) {
    await supabase.from('counselling_messages').update({ read_at: new Date().toISOString() })
      .eq('student_id', sid).eq('counsellor_id', counsellorId).neq('sender_id', v.id).is('read_at', null);
    await markNotificationKeyRead(v.id, chatKey(sid, counsellorId));
  }
  return { success: true, data: { partner, messages, markedRead: hasUnread } };
}

/** Sends a message in the viewer's own conversation. */
export async function sendCounsellingMessageAction(auth: Auth, input: { studentId?: string; content: string }): Promise<Result<CounsellingMessage>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const content = (input.content || '').trim();
  if (!content) return { success: false, error: 'Write a message first.' };
  if (content.length > MAX_MESSAGE) return { success: false, error: `Messages can be at most ${MAX_MESSAGE} characters.` };

  const thread = await resolveThread(v, input.studentId);
  if (!thread.success) return thread;
  if (!thread.data) return { success: false, error: 'You do not have a counsellor yet.' };
  const { studentId, counsellorId, counsellorRole } = thread.data;
  const fromStudent = v.id === studentId;
  const notifyPartner = () => notifyUsers([{ id: fromStudent ? counsellorId : studentId }], {
    key: chatKey(studentId, counsellorId), title: `Message from ${v.name}`, message: content.slice(0, 160), category: 'counselling',
    link: `/${fromStudent ? counsellorRole : 'student'}/counseling`, replace: true,
  });

  const supabase = db();
  if (!supabase) {
    const msg = { id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, senderId: v.id, senderRole: v.role, content, createdAt: new Date().toISOString(), readAt: null, studentId, counsellorId };
    localMessages.push(msg);
    await notifyPartner();
    return { success: true, data: msg };
  }
  const { data, error } = await supabase.from('counselling_messages')
    .insert({ student_id: studentId, counsellor_id: counsellorId, sender_id: v.id, sender_role: v.role, content })
    .select().single();
  if (error) return { success: false, error: dbError(error) };
  await notifyPartner();
  return { success: true, data: rowToMessage(data) };
}
