'use server';

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockFaculty, mockDepartments } from '@eduverse/api/src/mock-data';
import type { Auth } from '../../../lib/assessments-actions';
import { requireHod } from '../../../lib/caller-guard';

export interface TimetableFacultyOption {
  id: string;
  name: string;
  departmentId: string;
  departmentName: string;
}

/**
 * Look up a single faculty member (from any department) by their faculty ID.
 * Used by the HOD timetable to assign a faculty member from another department. HOD only.
 */
export async function findFacultyByIdAction(
  auth: Auth,
  facultyId: string
): Promise<{ success: true; faculty: TimetableFacultyOption } | { success: false; error: string }> {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  const id = String(facultyId || '').trim();
  if (!id) return { success: false, error: 'Enter a faculty ID' };

  if (isSupabaseConfigured()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if (!isUuid) return { success: false, error: 'No faculty found with this ID' };

    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, role, department_id')
      .eq('id', id)
      .maybeSingle();

    if (error || !data) return { success: false, error: 'No faculty found with this ID' };
    if (data.role !== 'faculty' && data.role !== 'hod') return { success: false, error: 'This ID does not belong to a faculty member' };

    let departmentName = '';
    if (data.department_id) {
      const { data: dept } = await supabase
        .from('departments')
        .select('name')
        .eq('id', data.department_id)
        .maybeSingle();
      departmentName = dept?.name || '';
    }

    return {
      success: true,
      faculty: {
        id: data.id,
        name: data.full_name,
        departmentId: data.department_id || '',
        departmentName,
      },
    };
  }

  const f = mockFaculty.find(m => m.id === id || m.userId === id);
  if (!f) return { success: false, error: 'No faculty found with this ID' };
  return {
    success: true,
    faculty: {
      id: f.id,
      name: f.name,
      departmentId: f.departmentId,
      departmentName: f.departmentName || mockDepartments.find(d => d.id === f.departmentId)?.name || '',
    },
  };
}
