'use server';

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import type { Auth } from './assessments-actions';
import { requireStaff } from './caller-guard';

const DEFAULT_SECTIONS = ['A', 'B', 'C'];

/**
 * Sections that exist for each year (1-4) in a department, based on student profiles.
 * Falls back to A/B/C for years with no students yet.
 * Signed-in staff only. HODs and faculty always get their own department; only an admin may
 * name another department. Anyone else gets empty lists.
 */
export async function getDepartmentSectionsAction(auth: Auth, departmentId?: string): Promise<Record<number, string[]>> {
  const result: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [] };
  const g = await requireStaff(auth);
  if (!g.ok) return result;
  departmentId = g.viewer.role === 'admin' ? departmentId : g.viewer.departmentId;

  if (isSupabaseConfigured() && departmentId) {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from('profiles')
      .select('academic_year, section')
      .eq('role', 'student')
      .eq('department_id', departmentId);

    (data || []).forEach((p: any) => {
      const y = Number(p.academic_year);
      const s = String(p.section || '').trim().toUpperCase();
      if (y >= 1 && y <= 4 && s && !result[y].includes(s)) result[y].push(s);
    });
  }

  for (const y of [1, 2, 3, 4]) {
    result[y] = result[y].length ? result[y].sort() : [...DEFAULT_SECTIONS];
  }
  return result;
}
