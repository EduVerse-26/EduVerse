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

  // Every server action starts here, and each Supabase round trip is slow (~300 ms), so the
  // verified identity is cached per access token for a short time.
  const now = Date.now();
  const hit = viewerCache.get(token);
  if (hit && hit.expires > now) return hit.viewer;
  const expMs = tokenExpiryMs(token);
  if (expMs && expMs <= now) return null;

  const viewer = loadViewer(token);
  viewerCache.set(token, { viewer, expires: Math.min(now + VIEWER_TTL_MS, expMs || Infinity) });
  viewer.then(v => { if (!v) viewerCache.delete(token); }, () => viewerCache.delete(token));
  if (viewerCache.size > 1000) {
    for (const [k, e] of viewerCache) if (e.expires <= now) viewerCache.delete(k);
    if (viewerCache.size > 1000) viewerCache.delete(viewerCache.keys().next().value!);
  }
  return viewer;
}

const VIEWER_TTL_MS = 60_000;
const viewerCache = new Map<string, { viewer: Promise<Viewer | null>; expires: number }>();

/** Forget cached identities, e.g. after a profile's role, department, year or section changes. */
export async function clearViewerCache() {
  viewerCache.clear();
}

/** Reads the `exp` claim of a JWT (no verification: only used to stop caching an expired token). */
function tokenExpiryMs(token: string): number | undefined {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

async function loadViewer(token: string): Promise<Viewer | null> {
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

/**
 * Whether a targeted item (resource, quiz, exam, assignment) is meant for this student.
 * Untargeted fields match everyone. Each field the item sets must be matched by a known
 * attribute of the student: a student with no department, year or section on record does
 * not see items limited to one. The single rule for the whole app (also used by /api/resources).
 */
export function visibleToStudent(item: Targeted, v: Viewer): boolean {
  if (item.departmentId && item.departmentId !== v.departmentId) return false;
  if (item.academicYear && item.academicYear !== v.academicYear) return false;
  if (item.sections?.length && (!v.section || !item.sections.map(s => s.toUpperCase()).includes(v.section))) return false;
  return true;
}

export function normalizeSections(input: unknown): string[] {
  const arr = Array.isArray(input) ? input : String(input || '').split(',');
  return [...new Set(arr.map(s => String(s).trim().toUpperCase()).filter(s => s && s !== 'ALL'))].sort();
}
