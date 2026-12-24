'use server';

import { createAdminClient, isSupabaseConfigured, registerLocalAccount } from '@eduverse/api';
import { sendStudentCredentialsEmail } from '../../../lib/email-service';
import { checkPhone } from '@eduverse/utils';
import { mockStudents, mockDepartments } from '@eduverse/api/src/mock-data';
import type { Auth } from '../../../lib/assessments-actions';
import { requireHod, personInDepartment, reusableAccountError, NOT_IN_DEPARTMENT } from '../../../lib/caller-guard';

function generatePassword() {
  return 'Stu@' + Math.random().toString(36).substring(2, 7).toUpperCase() + '!';
}

interface NewStudent {
  name: string;
  email: string;
  phone: string;
  departmentId?: string; // ignored: the HOD's own department is always used
  rollNumber: string;
  academicYear: number;
  section: string;
}

/** HOD only. The student is created in the calling HOD's department. */
export async function addStudentAction(auth: Auth, input: NewStudent) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  return createStudent({ ...input, departmentId: g.viewer.departmentId! });
}

async function createStudent(input: NewStudent & { departmentId: string }) {
  if (!input?.name?.trim() || !input?.email?.trim()) return { success: false, error: 'Name and email are required.' };
  const phoneCheck = checkPhone(input.phone);
  if (!phoneCheck.ok) return { success: false, error: phoneCheck.error };
  input = { ...input, phone: phoneCheck.phone };

  const password = generatePassword();
  const normalizedEmail = input.email.trim().toLowerCase();
  const loginUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/student/login`;
  let departmentName = mockDepartments.find(d => d.id === input.departmentId)?.name || '';
  
  if (isSupabaseConfigured()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.departmentId);
    if (!isUuid) return { success: false, error: 'Cannot insert: Invalid department ID.' };
    
    const supabase = createAdminClient();
    const { data: deptRow } = await supabase.from('departments').select('name').eq('id', input.departmentId).maybeSingle();
    if (deptRow?.name) departmentName = deptRow.name;
    
    const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password: password,
      email_confirm: true,
    });
    
    let userId = authData?.user?.id;
    
    if (authErr) {
      if (authErr.message.includes('already been registered') || authErr.message.includes('already exists')) {
        const { data: existing } = await supabase.from('profiles').select('id').eq('email', normalizedEmail).maybeSingle();
        if (existing?.id) {
          userId = existing.id;
        } else {
          const list = await supabase.auth.admin.listUsers();
          userId = list.data.users.find((u: any) => u.email?.toLowerCase() === normalizedEmail)?.id;
        }
        if (userId) {
          const conflict = await reusableAccountError(supabase, userId, 'student', input.departmentId);
          if (conflict) return { success: false, error: conflict };
          await supabase.auth.admin.updateUserById(userId, { password, email_confirm: true });
        } else {
          return { success: false, error: authErr.message };
        }
      } else {
        return { success: false, error: authErr.message };
      }
    }
    
    if (!userId) return { success: false, error: 'Failed to create user' };
    
    const { error: profileErr } = await supabase.from('profiles').upsert({
      id: userId,
      full_name: input.name,
      email: normalizedEmail,
      role: 'student',
      phone: input.phone,
      department_id: input.departmentId,
      status: 'active',
      must_change_password: true,
      roll_number: input.rollNumber,
      academic_year: input.academicYear,
      section: input.section
    });
    
    if (profileErr) return { success: false, error: profileErr.message };
  } else {
    // Local fallback
    const id = `usr-stu-${Date.now()}`;
    registerLocalAccount({
      id,
      name: input.name,
      email: normalizedEmail,
      password,
      role: 'student',
      phone: input.phone,
      mustChangePassword: true,
      departmentId: input.departmentId
    });
  }

  const emailResult = await sendStudentCredentialsEmail({
    name: input.name,
    email: normalizedEmail,
    temporaryPassword: password,
    departmentName: departmentName || undefined,
    loginUrl
  });

  return { success: true, password, emailResult };
}

/** HOD only. Every student is created in the calling HOD's department. */
export async function addBulkStudentAction(auth: Auth, studentList: any[]) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error, successCount: 0, emailSentCount: 0, errors: [g.error], emailWarnings: [] as string[] };
  const departmentId = g.viewer.departmentId!;
  if (!Array.isArray(studentList)) studentList = [];
  let successCount = 0;
  let emailSentCount = 0;
  let errors: string[] = [];
  let emailWarnings: string[] = [];
  
  for (const student of studentList) {
    const email = student.Email || student.email;
    const res = await createStudent({
      name: student.Name || student.name || 'Unknown',
      email,
      phone: student.Phone?.toString() || student.phone?.toString() || '',
      departmentId,
      rollNumber: student['Roll Number'] || student.rollNumber || `TEMP-${Math.floor(Math.random()*1000)}`,
      academicYear: parseInt(student['Academic Year'] || student.academicYear || student.Year || student.year) || 1,
      section: student.Section || student.section || 'A'
    });
    
    if (res.success) {
      successCount++;
      if (res.emailResult?.success && res.emailResult?.mode !== 'development') {
        emailSentCount++;
      } else {
        emailWarnings.push(`${email}: ${res.emailResult?.error || res.emailResult?.statusMessage || 'Email not sent'}`);
      }
    } else {
      errors.push(`${email}: ${res.error}`);
    }
  }
  
  return { success: true, successCount, emailSentCount, errors, emailWarnings };
}

/** HOD only: the students of the calling HOD's department. */
export async function getStudentsAction(auth: Auth) {
  const g = await requireHod(auth);
  if (!g.ok) return [];
  const departmentId = g.viewer.departmentId!;
  if (isSupabaseConfigured()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(departmentId);
    if (!isUuid) return [];
    
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('department_id', departmentId)
      .eq('role', 'student')
      .order('full_name');
      
    if (error || !data) return [];
    
    return data.map((p: any) => ({
      id: p.id,
      userId: p.id,
      name: p.full_name || "Unnamed student",
      email: p.email,
      phone: p.phone || '',
      role: p.role,
      status: p.status,
      rollNumber: p.roll_number || 'N/A',
      academicYear: p.academic_year || 1,
      section: p.section || 'A',
      departmentId: p.department_id,
      isActive: p.status === 'active'
    }));
  }
  return mockStudents.filter(s => s.departmentId === departmentId).map(s => ({...s, academicYear: 1}));
}

/** HOD only, and only for a student of the HOD's own department. */
export async function deleteStudentAction(auth: Auth, userId: string) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  if (!userId) return { success: false, error: 'User ID is required' };
  if (!(await personInDepartment(userId, 'student', g.viewer.departmentId!))) return { success: false, error: NOT_IN_DEPARTMENT };

  if (isSupabaseConfigured()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
    if (!isUuid) return { success: false, error: 'Invalid user ID (stale demo record). Refresh the page and try again.' };

    const supabase = createAdminClient();
    await supabase.from('counselling_assignments').delete().eq('student_id', userId);
    const { error: profileErr } = await supabase.from('profiles').delete().eq('id', userId);
    if (profileErr) return { success: false, error: profileErr.message };
    
    const { error: authErr } = await supabase.auth.admin.deleteUser(userId);
    if (authErr && !/not found|does not exist/i.test(authErr.message)) return { success: false, error: authErr.message };
    
    return { success: true };
  }
  return { success: true };
}

/** HOD only, and only for a student of the HOD's own department. */
export async function editStudentAction(auth: Auth, input: {
  userId: string;
  name: string;
  phone: string;
  rollNumber: string;
  academicYear: number;
  section: string;
}) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  if (!input?.userId) return { success: false, error: 'User ID is required' };
  if (!(await personInDepartment(input.userId, 'student', g.viewer.departmentId!))) return { success: false, error: NOT_IN_DEPARTMENT };
  const phoneCheck = checkPhone(input.phone);
  if (!phoneCheck.ok) return { success: false, error: phoneCheck.error };
  input = { ...input, phone: phoneCheck.phone };

  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error } = await supabase.from('profiles').update({
      full_name: input.name,
      phone: input.phone,
      roll_number: input.rollNumber,
      academic_year: input.academicYear,
      section: input.section
    }).eq('id', input.userId).eq('role', 'student').eq('department_id', g.viewer.departmentId!);
    
    if (error) return { success: false, error: error.message };
    return { success: true };
  }
  return { success: true };
}
