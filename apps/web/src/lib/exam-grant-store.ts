/**
 * Faculty-granted re-attempt windows and the class roster for a targeted exam.
 * Server-only helpers (not server actions).
 */
import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockStudents } from '@eduverse/api/src/mock-data';
import type { ExamKind } from './exam-session-store';

export interface ExamGrant {
  id: string;
  kind: ExamKind;
  examId: string;
  studentId: string;
  studentName?: string;
  grantedBy: string;
  grantedByName?: string;
  reason?: string;
  availableUntil: string;
  usedAt?: string;
  revokedAt?: string;
  createdAt: string;
}

export const mockGrants: ExamGrant[] = [];

export function grantDb() { return isSupabaseConfigured() ? createAdminClient() : null; }

export function rowToGrant(r: any): ExamGrant {
  return {
    id: r.id, kind: r.kind, examId: r.exam_id, studentId: r.student_id, studentName: r.student_name || undefined,
    grantedBy: r.granted_by, grantedByName: r.granted_by_name || undefined, reason: r.reason || undefined,
    availableUntil: r.available_until, usedAt: r.used_at || undefined, revokedAt: r.revoked_at || undefined,
    createdAt: r.created_at,
  };
}

const isActive = (g: ExamGrant) => !g.usedAt && !g.revokedAt && new Date(g.availableUntil).getTime() > Date.now();

/** The student's current unused, unexpired grant for an exam (if any). */
export async function loadActiveGrant(kind: ExamKind, examId: string, studentId: string): Promise<ExamGrant | null> {
  const supabase = grantDb();
  if (!supabase) {
    return mockGrants.filter(g => g.kind === kind && g.examId === examId && g.studentId === studentId && isActive(g))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] || null;
  }
  const { data } = await supabase.from('exam_grants').select('*')
    .eq('kind', kind).eq('exam_id', examId).eq('student_id', studentId)
    .is('used_at', null).is('revoked_at', null).gt('available_until', new Date().toISOString())
    .order('created_at', { ascending: false }).limit(1);
  return data?.[0] ? rowToGrant(data[0]) : null;
}

export async function markGrantUsed(id: string) {
  const supabase = grantDb();
  if (!supabase) { const g = mockGrants.find(x => x.id === id); if (g) g.usedAt = new Date().toISOString(); return; }
  await supabase.from('exam_grants').update({ used_at: new Date().toISOString() }).eq('id', id);
}

export interface RosterStudent { id: string; name: string; rollNumber: string; section: string }

/** Students targeted by an item (department + year + sections). */
export async function getTargetRoster(item: { academicYear?: number; sections?: string[]; departmentId?: string }): Promise<RosterStudent[]> {
  const sections = (item.sections || []).map(s => s.toUpperCase());
  const supabase = grantDb();
  if (supabase) {
    let q = supabase.from('profiles').select('id, full_name, roll_number, section').eq('role', 'student');
    if (item.departmentId) q = q.eq('department_id', item.departmentId);
    if (item.academicYear) q = q.eq('academic_year', item.academicYear);
    const { data } = await q.order('roll_number');
    return (data || [])
      .map((s: any) => ({ id: s.id, name: s.full_name || 'Student', rollNumber: s.roll_number || '', section: String(s.section || '').toUpperCase() }))
      .filter((s: RosterStudent) => !sections.length || sections.includes(s.section));
  }
  return mockStudents
    .filter(s => (!item.academicYear || Math.ceil(s.semester / 2) === item.academicYear) && (!sections.length || sections.includes(s.section.toUpperCase())))
    .map(s => ({ id: s.userId, name: s.name, rollNumber: s.rollNumber, section: s.section }));
}
