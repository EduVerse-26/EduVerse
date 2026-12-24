'use server';

import { createAdminClient, isSupabaseConfigured, registerLocalAccount } from '@eduverse/api';
import { sendRawMail, sendFacultyCredentialsEmail } from '../../../lib/email-service';
import { checkPhone } from '@eduverse/utils';

// Mock array fallback
import { mockFaculty, mockUsers, mockDepartments } from '@eduverse/api/src/mock-data';
import type { Auth } from '../../../lib/assessments-actions';
import { requireHod, personInDepartment, reusableAccountError, NOT_IN_DEPARTMENT } from '../../../lib/caller-guard';

function generatePassword() {
  return 'Fac@' + Math.random().toString(36).substring(2, 7).toUpperCase() + '!';
}

interface NewFaculty {
  name: string;
  email: string;
  phone: string;
  departmentId?: string; // ignored: the HOD's own department is always used
  designation: string;
  specialization: string;
  joiningDate: string;
}

/** HOD only. The faculty member is created in the calling HOD's department. */
export async function addFacultyAction(auth: Auth, input: NewFaculty) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  return createFaculty({ ...input, departmentId: g.viewer.departmentId! });
}

async function createFaculty(input: NewFaculty & { departmentId: string }) {
  if (!input?.name?.trim() || !input?.email?.trim()) return { success: false, error: 'Name and email are required.' };
  const phoneCheck = checkPhone(input.phone);
  if (!phoneCheck.ok) return { success: false, error: phoneCheck.error };
  input = { ...input, phone: phoneCheck.phone };

  const password = generatePassword();
  const normalizedEmail = input.email.trim().toLowerCase();
  let departmentName = mockDepartments.find(d => d.id === input.departmentId)?.name || '';
  
  if (isSupabaseConfigured()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.departmentId);
    if (!isUuid) return { success: false, error: 'Cannot insert: Invalid department ID (You are likely logged in as a mock user with a non-UUID department while connected to a real database).' };
    
    const supabase = createAdminClient();
    const { data: deptRow } = await supabase.from('departments').select('name').eq('id', input.departmentId).maybeSingle();
    if (deptRow?.name) departmentName = deptRow.name;
    
    // Create Auth User
    const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
    });
    
    let userId = authData?.user?.id;
    if (authErr && (authErr.message.includes('already exists') || authErr.message.includes('already been registered'))) {
        const list = await supabase.auth.admin.listUsers();
        userId = list.data.users.find((u: any) => u.email?.toLowerCase() === normalizedEmail)?.id;
        
        // If user already existed, their password in Supabase Auth wasn't updated!
        // We must update it to the new temporary password we are about to email them.
        if (userId) {
          const conflict = await reusableAccountError(supabase, userId, 'faculty', input.departmentId);
          if (conflict) return { success: false, error: conflict };
          await supabase.auth.admin.updateUserById(userId, { password, email_confirm: true });
        }
    } else if (authErr) {
        return { success: false, error: authErr.message };
    }
    
    if (!userId) return { success: false, error: 'Failed to create auth user' };
    
    // Create Profile
    const { error: profileErr } = await supabase.from('profiles').upsert({
      id: userId,
      full_name: input.name,
      email: normalizedEmail,
      role: 'faculty',
      phone: input.phone,
      designation: input.designation,
      specialization: input.specialization,
      department_id: input.departmentId,
      status: 'active',
      must_change_password: true,
    });
    
    if (profileErr) return { success: false, error: profileErr.message };

    // Ideally we would have a faculty table to insert designation/specialization
    // Since we don't have it in schema, we skip storing it in DB, 
    // but the user is correctly created as a faculty member in the system.
  } else {
    // Local fallback
    const id = `usr-fac-${Date.now()}`;
    mockFaculty.unshift({
      id,
      userId: id,
      name: input.name,
      email: normalizedEmail,
      phone: input.phone,
      departmentId: input.departmentId,
      departmentName: 'Mock Dept',
      designation: input.designation,
      specialization: input.specialization,
      joiningDate: input.joiningDate,
      isActive: true,
      courseIds: [],
      counselingStudentIds: []
    });
    registerLocalAccount({
      id,
      email: normalizedEmail,
      name: input.name,
      password,
      role: 'faculty',
      phone: input.phone,
      mustChangePassword: true,
      departmentId: input.departmentId
    });
  }
  
  // Send structured email to faculty
  const loginUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/faculty/login`;
  
  // Use the nicely formatted faculty HTML email matching the HOD template
  const emailResult = await sendFacultyCredentialsEmail({
    name: input.name,
    email: normalizedEmail,
    temporaryPassword: password,
    departmentName: departmentName || undefined,
    loginUrl: loginUrl
  });
  
  return { success: true, password, emailResult };
}

/** HOD only. Every faculty member is created in the calling HOD's department. */
export async function addBulkFacultyAction(auth: Auth, facultyList: any[]) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error, successCount: 0, emailSentCount: 0, errors: [g.error], emailWarnings: [] as string[] };
  const departmentId = g.viewer.departmentId!;
  if (!Array.isArray(facultyList)) facultyList = [];
  let successCount = 0;
  let emailSentCount = 0;
  let errors: string[] = [];
  let emailWarnings: string[] = [];
  
  for (const faculty of facultyList) {
    const res = await createFaculty({
      name: faculty.Name || faculty.name,
      email: faculty.Email || faculty.email,
      phone: faculty.Phone?.toString() || faculty.phone?.toString() || '',
      departmentId,
      designation: faculty.Designation || faculty.designation || 'Assistant Professor',
      specialization: faculty.Specialization || faculty.specialization || 'General',
      joiningDate: faculty['Joining Date'] || faculty.joiningDate || new Date().toISOString().split('T')[0],
    });
    
    if (res.success) {
      successCount++;
      if (res.emailResult?.success && res.emailResult?.mode !== 'development') {
        emailSentCount++;
      } else {
        emailWarnings.push(`${faculty.Email || faculty.email}: ${res.emailResult?.error || res.emailResult?.statusMessage || 'Email not sent'}`);
      }
    } else {
      errors.push(`${faculty.Email || faculty.email}: ${res.error}`);
    }
  }
  
  return { success: true, successCount, emailSentCount, errors, emailWarnings };
}

/** HOD only: the faculty (and HOD) of the calling HOD's department. */
export async function getFacultyAction(auth: Auth) {
  const g = await requireHod(auth);
  if (!g.ok) return [];
  const departmentId = g.viewer.departmentId!;
  if (isSupabaseConfigured()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(departmentId);
    if (!isUuid) return []; // Safely return empty if it's a mock ID like "dept-1"
    
    const supabase = createAdminClient();
    const { data: profiles, error } = await supabase
      .from('profiles')
      .select('*')
      .in('role', ['faculty', 'hod']) // an HOD is also a faculty member of their department
      .eq('department_id', departmentId);
      
    if (!error && profiles) {
      return profiles.map((p: any) => ({
        id: p.id,
        userId: p.id,
        name: p.full_name || "Unnamed faculty",
        email: p.email,
        phone: p.phone || '',
        departmentId: p.department_id,
        departmentName: '', // Fetch from dept if needed
        designation: p.designation || (p.role === 'hod' ? 'Head of Department' : 'Faculty'),
        isHod: p.role === 'hod',
        specialization: p.specialization || 'General',
        joiningDate: p.created_at,
        isActive: p.status === 'active',
        counselingStudentIds: []
      }));
    }
  }
  
  return mockFaculty.filter(f => f.departmentId === departmentId);
}


/** HOD only, and only for a faculty member of the HOD's own department. */
export async function deleteFacultyAction(auth: Auth, userId: string) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  if (!userId) return { success: false, error: 'User ID is required' };
  if (!(await personInDepartment(userId, 'faculty', g.viewer.departmentId!))) return { success: false, error: NOT_IN_DEPARTMENT };
  
  if (isSupabaseConfigured()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
    if (!isUuid) return { success: false, error: 'Invalid user ID (stale demo record). Refresh the page and try again.' };

    const supabase = createAdminClient();
    const { data: target } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle();
    if (target?.role === 'hod') return { success: false, error: "An HOD's faculty account can only be removed by the administrator, by deleting the HOD." };
    await supabase.from('course_allocations').delete().eq('faculty_id', userId);
    await supabase.from('courses').update({ faculty_id: null }).eq('faculty_id', userId);
    await supabase.from('counselling_assignments').delete().eq('counsellor_id', userId); // free their counselling students
    const { error: profileErr } = await supabase.from('profiles').delete().eq('id', userId);
    if (profileErr) return { success: false, error: profileErr.message };
    
    const { error: authErr } = await supabase.auth.admin.deleteUser(userId);
    if (authErr && !/not found|does not exist/i.test(authErr.message)) return { success: false, error: authErr.message };
    
    return { success: true };
  }
  
  // Local mock fallback
  if (mockUsers.some(u => u.id === userId && u.role === 'hod')) {
    return { success: false, error: "An HOD's faculty account can only be removed by the administrator, by deleting the HOD." };
  }
  const idx = mockFaculty.findIndex(f => f.userId === userId);
  if (idx !== -1) mockFaculty.splice(idx, 1);
  return { success: true };
}


/** HOD only, and only for a faculty member (or the HOD) of the HOD's own department. */
export async function editFacultyAction(auth: Auth, input: {
  userId: string;
  name: string;
  phone: string;
  designation: string;
  specialization: string;
}) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  if (!input?.userId) return { success: false, error: 'User ID is required' };
  if (!(await personInDepartment(input.userId, 'faculty', g.viewer.departmentId!))) return { success: false, error: NOT_IN_DEPARTMENT };
  const phoneCheck = checkPhone(input.phone);
  if (!phoneCheck.ok) return { success: false, error: phoneCheck.error };
  input = { ...input, phone: phoneCheck.phone };

  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error } = await supabase.from('profiles').update({
      full_name: input.name,
      phone: input.phone,
      designation: input.designation,
      specialization: input.specialization,
    }).eq('id', input.userId).in('role', ['faculty', 'hod']).eq('department_id', g.viewer.departmentId!);
    
    if (error) return { success: false, error: error.message };
    return { success: true };
  }
  
  // Local fallback
  const idx = mockFaculty.findIndex(f => f.userId === input.userId);
  if (idx !== -1) {
    mockFaculty[idx].name = input.name;
    mockFaculty[idx].phone = input.phone;
    mockFaculty[idx].designation = input.designation;
    mockFaculty[idx].specialization = input.specialization;
  }
  return { success: true };
}
