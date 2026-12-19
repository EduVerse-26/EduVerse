'use server';

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockUsers, mockStudents, mockFaculty, mockDepartments } from '@eduverse/api/src/mock-data';
import { getViewer } from './server-viewer';
import { checkPhone } from '@eduverse/utils';
import type { Auth } from './assessments-actions';

export interface MyProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  phone: string;
  status: string;
  departmentName?: string;
  departmentCode?: string;
  createdAt?: string;
  // Faculty / HOD
  designation?: string;
  specialization?: string;
  // Student
  rollNumber?: string;
  academicYear?: number;
  section?: string;
}

type Result<T> = { success: true; data: T } | { success: false; error: string };
const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';

/** The signed-in user's own profile. */
export async function getMyProfileAction(auth: Auth): Promise<Result<MyProfile>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };

  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { data: p, error } = await supabase.from('profiles').select('*').eq('id', v.id).maybeSingle();
    if (error || !p) return { success: false, error: error?.message || 'Profile not found' };
    let dept: { name?: string; code?: string } | null = null;
    if (p.department_id) {
      const { data } = await supabase.from('departments').select('name, code').eq('id', p.department_id).maybeSingle();
      dept = data;
    }
    return {
      success: true,
      data: {
        id: p.id, name: p.full_name || '', email: p.email || '', role: p.role, phone: p.phone || '',
        status: p.status || 'active', createdAt: p.created_at,
        departmentName: dept?.name, departmentCode: dept?.code,
        designation: p.designation || undefined, specialization: p.specialization || undefined,
        rollNumber: p.roll_number || undefined,
        academicYear: p.academic_year ? Number(p.academic_year) : undefined,
        section: p.section || undefined,
      },
    };
  }

  // Local development fallback
  const u = mockUsers.find(m => m.id === v.id);
  const stu = mockStudents.find(s => s.userId === v.id);
  const fac = mockFaculty.find(f => f.userId === v.id);
  const deptId = u?.departmentId || v.departmentId;
  const dept = mockDepartments.find(d => d.id === deptId);
  return {
    success: true,
    data: {
      id: v.id, name: u?.name || v.name, email: u?.email || '', role: v.role, phone: u?.phone || stu?.phone || fac?.phone || '',
      status: 'active', createdAt: u?.createdAt, departmentName: dept?.name, departmentCode: dept?.code,
      designation: fac?.designation, specialization: fac?.specialization,
      rollNumber: stu?.rollNumber, academicYear: stu ? Math.ceil(stu.semester / 2) : undefined, section: stu?.section,
    },
  };
}

/** Users may update their own phone number (name, role, year and section are managed by HOD/Admin). */
export async function updateMyPhoneAction(auth: Auth, phone: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const phoneCheck = checkPhone(phone);
  if (!phoneCheck.ok) return { success: false, error: phoneCheck.error };
  const clean = phoneCheck.phone;

  if (isSupabaseConfigured()) {
    const { error } = await createAdminClient().from('profiles').update({ phone: clean || null }).eq('id', v.id);
    if (error) return { success: false, error: error.message };
    return { success: true, data: null };
  }
  const u = mockUsers.find(m => m.id === v.id);
  if (u) u.phone = clean;
  return { success: true, data: null };
}
