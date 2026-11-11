/**
 * Server-only helpers to identify the signed-in user from their Supabase access token,
 * and to decide whether a targeted item (year / sections / department) is visible to a student.
 * Import only from server actions or route handlers.
 */
import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockStudents } from '@eduverse/api/src/mock-data';

export interface Viewer {
  id: string;
  role: 'admin' | 'hod' | 'faculty' | 'student' | string;
  name: string;
  departmentId?: string;
  academicYear?: number;
  section?: string;
  rollNumber?: string;
}

/** Identity hint from the client, trusted ONLY in local development (no Supabase). */
export interface LocalUserHint {
  id: string;
  role: string;
  name?: string;
  departmentId?: string;
}

export async function getViewer(token: string | undefined, localHint?: LocalUserHint): Promise<Viewer | null> {
  if (!isSupabaseConfigured()) {
    if (!localHint?.id) return null;
    const stu = mockStudents.find(s => s.userId === localHint.id || s.id === localHint.id);
    return {
      id: localHint.id,
      role: localHint.role,
      name: localHint.name || 'User',
      departmentId: localHint.departmentId || stu?.departmentId,
      academicYear: stu ? Math.ceil(stu.semester / 2) : undefined,
      section: stu?.section?.toUpperCase(),
      rollNumber: stu?.rollNumber,
    };
  }
  if (!token) return null;

  const supabase = createAdminClient();
  const { data: userData, error } = await supabase.auth.getUser(token);
  if (error || !userData?.user) return null;

  const { data: p } = await supabase
    .from('profiles')
    .select('id, role, full_name, department_id, academic_year, section, roll_number')
    .eq('id', userData.user.id)
    .maybeSingle();
  if (!p) return null;

  return {
    id: p.id,
    role: p.role,
    name: p.full_name || 'User',
    departmentId: p.department_id || undefined,
    academicYear: p.academic_year ? Number(p.academic_year) : undefined,
    section: p.section ? String(p.section).trim().toUpperCase() : undefined,
    rollNumber: p.roll_number || undefined,
  };
}

export const isStaff = (v: Viewer | null) => !!v && v.role !== 'student';

export interface Targeted {
  academicYear?: number;
  sections?: string[];
  departmentId?: string;
}

/** Untargeted fields match everyone. */
export function visibleToStudent(item: Targeted, v: Viewer): boolean {
  if (item.departmentId && v.departmentId && item.departmentId !== v.departmentId) return false;
  if (item.academicYear && item.academicYear !== v.academicYear) return false;
  if (item.sections?.length && (!v.section || !item.sections.map(s => s.toUpperCase()).includes(v.section))) return false;
  return true;
}

export function normalizeSections(input: unknown): string[] {
  const arr = Array.isArray(input) ? input : String(input || '').split(',');
  return [...new Set(arr.map(s => String(s).trim().toUpperCase()).filter(s => s && s !== 'ALL'))].sort();
}
