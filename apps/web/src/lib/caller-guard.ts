/**
 * Server-only checks of who is calling a server action. Not a 'use server' file on purpose:
 * nothing here may be callable from the browser. Import it from server actions only.
 *
 * Every check verifies the caller with getViewer() (the Supabase access token, or the local
 * development hint when Supabase is not configured) and never trusts ids sent by the browser.
 */
import { createAdminClient, isSupabaseConfigured, findLocalAccountById } from '@eduverse/api';
import { mockUsers, mockStudents, mockFaculty, mockCourses, mockCourseAllocations } from '@eduverse/api/src/mock-data';
import { getViewer, type Viewer } from './server-viewer';
import type { Auth } from './assessments-actions';

export const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
export const ADMIN_ONLY = 'Only admins can do this.';
export const HOD_ONLY = 'Only the Head of Department can do this.';
export const STAFF_ONLY = 'Only staff can do this.';
export const NO_DEPARTMENT = 'Your account is not linked to a department.';
export const NOT_IN_DEPARTMENT = 'That record does not belong to your department.';

export type Guard = { ok: true; viewer: Viewer } | { ok: false; error: string };

/** The verified caller, or null. Tolerates a missing or malformed auth argument. */
export async function callerOf(auth: Auth | undefined | null): Promise<Viewer | null> {
  if (!auth || typeof auth !== 'object') return null;
  const token = typeof auth.token === 'string' ? auth.token : '';
  return getViewer(token, auth.local);
}

/** Admin-only check: null when allowed, otherwise the error to return. */
export async function admin(auth: Auth): Promise<string | null> {
  const v = await callerOf(auth);
  if (!v) return NOT_SIGNED_IN;
  return v.role === 'admin' ? null : ADMIN_ONLY;
}

export async function requireAdmin(auth: Auth): Promise<Guard> {
  const v = await callerOf(auth);
  if (!v) return { ok: false, error: NOT_SIGNED_IN };
  if (v.role !== 'admin') return { ok: false, error: ADMIN_ONLY };
  return { ok: true, viewer: v };
}

/** HOD with a department. Use viewer.departmentId, never a department sent by the browser. */
export async function requireHod(auth: Auth): Promise<Guard> {
  const v = await callerOf(auth);
  if (!v) return { ok: false, error: NOT_SIGNED_IN };
  if (v.role !== 'hod') return { ok: false, error: HOD_ONLY };
  if (!v.departmentId) return { ok: false, error: NO_DEPARTMENT };
  return { ok: true, viewer: v };
}

/** Any signed-in admin, HOD or faculty member. */
export async function requireStaff(auth: Auth): Promise<Guard> {
  const v = await callerOf(auth);
  if (!v) return { ok: false, error: NOT_SIGNED_IN };
  if (!['admin', 'hod', 'faculty'].includes(v.role)) return { ok: false, error: STAFF_ONLY };
  return { ok: true, viewer: v };
}

type PersonKind = 'student' | 'faculty';
const ROLES: Record<PersonKind, string[]> = { student: ['student'], faculty: ['faculty', 'hod'] };

/** Role and department of a user, from the database or the in-memory sample data. */
async function lookupPerson(userId: string, kind: PersonKind): Promise<{ role: string; departmentId?: string } | null> {
  if (!userId) return null;
  if (isSupabaseConfigured()) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return null;
    const { data } = await createAdminClient().from('profiles').select('role, department_id').eq('id', userId).maybeSingle();
    return data ? { role: data.role, departmentId: data.department_id || undefined } : null;
  }
  if (kind === 'student') {
    const s = mockStudents.find(x => x.userId === userId || x.id === userId);
    if (s) return { role: 'student', departmentId: s.departmentId };
  } else {
    const f = mockFaculty.find(x => x.userId === userId || x.id === userId);
    if (f) return { role: mockUsers.find(u => u.id === f.userId)?.role === 'hod' ? 'hod' : 'faculty', departmentId: f.departmentId };
  }
  const u = mockUsers.find(x => x.id === userId);
  if (u) return { role: u.role, departmentId: u.departmentId };
  const a = findLocalAccountById(userId);
  return a ? { role: a.role, departmentId: a.departmentId } : null;
}

/** Is this user a student (or faculty member / HOD) of the given department? */
export async function personInDepartment(userId: string, kind: PersonKind, departmentId: string): Promise<boolean> {
  const p = await lookupPerson(userId, kind);
  return !!p && ROLES[kind].includes(p.role) && !!p.departmentId && p.departmentId === departmentId;
}

/** Is this user a faculty member or HOD of any department? */
export async function isFacultyMember(userId: string): Promise<boolean> {
  const p = await lookupPerson(userId, 'faculty');
  return !!p && ROLES.faculty.includes(p.role);
}

export async function courseInDepartment(courseId: string, departmentId: string): Promise<boolean> {
  if (!courseId) return false;
  if (isSupabaseConfigured()) {
    const { data } = await createAdminClient().from('courses').select('department_id').eq('id', courseId).maybeSingle();
    return !!data && data.department_id === departmentId;
  }
  return mockCourses.some(c => c.id === courseId && c.departmentId === departmentId);
}

export async function allocationInDepartment(allocationId: string, departmentId: string): Promise<boolean> {
  if (!allocationId) return false;
  if (isSupabaseConfigured()) {
    const { data } = await createAdminClient()
      .from('course_allocations')
      .select('course:courses!inner(department_id)')
      .eq('id', allocationId)
      .maybeSingle();
    const course: any = (data as any)?.course;
    return !!course && (Array.isArray(course) ? course[0]?.department_id : course.department_id) === departmentId;
  }
  const a = mockCourseAllocations.find(x => x.id === allocationId);
  return !!a && mockCourses.some(c => c.id === a.courseId && c.departmentId === departmentId);
}

/**
 * When an HOD adds someone whose email already has a login, that login may only be reused
 * if it has no profile yet, or is already the same kind of account in the same department.
 * Otherwise adding would reset another person's password and overwrite their profile.
 */
export async function reusableAccountError(supabase: any, userId: string, kind: PersonKind, departmentId: string): Promise<string | null> {
  const { data } = await supabase.from('profiles').select('role, department_id').eq('id', userId).maybeSingle();
  if (!data) return null;
  if (ROLES[kind].includes(data.role) && data.department_id === departmentId) return null;
  return 'This email already belongs to another account. Use a different email.';
}
