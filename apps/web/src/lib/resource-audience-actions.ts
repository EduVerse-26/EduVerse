'use server';

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';

const DEFAULT_SECTIONS = ['A', 'B', 'C'];

/**
 * Sections that exist for each year (1-4) in a department, based on student profiles.
 * Falls back to A/B/C for years with no students yet.
 */
export async function getDepartmentSectionsAction(departmentId?: string): Promise<Record<number, string[]>> {
  const result: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [] };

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
