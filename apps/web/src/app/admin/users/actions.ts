'use server';

import { createAdminClient, isSupabaseConfigured, registerLocalAccount, deleteLocalAccount } from '@eduverse/api';
import { UserRole, User } from '@eduverse/types';
import { sendHodCredentialsEmail, sendAccountDeletedEmail, getEmailTransportInfo, sendTestEmail, type SendEmailResult } from '../../../lib/email-service';
import { mockUsers, mockDepartments, mockFaculty } from '@eduverse/api/src/mock-data';
import { checkPhone } from '@eduverse/utils';
import type { Auth } from '../../../lib/assessments-actions';
import { admin } from '../../../lib/caller-guard';

// Helper to generate a secure temporary password if none provided
function generateTemporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#%';
  let pass = 'Hod@';
  for (let i = 0; i < 6; i++) {
    pass += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pass;
}

/** Admin only. */
export async function createAdminUserAction(auth: Auth, input: {
  name: string;
  email: string;
  role: UserRole;
  password?: string;
  phone?: string;
  departmentId?: string;
}) {
  const denied = await admin(auth);
  if (denied) return { success: false, error: denied };
  if (!input?.name?.trim() || !input?.email?.trim()) return { success: false, error: 'Name and email are required.' };
  // Enforce that Admin can ONLY create HOD accounts
  if (input.role !== 'hod') {
    return { 
      success: false, 
      error: 'Security Policy: Administrators are exclusively authorized to create Head of Department (HOD) accounts.' 
    };
  }

  const phoneCheck = checkPhone(input.phone);
  if (!phoneCheck.ok) return { success: false, error: phoneCheck.error };
  const phone = phoneCheck.phone;

  const temporaryPassword = input.password?.trim() || generateTemporaryPassword();
  const normalizedEmail = input.email.trim().toLowerCase();

  // Find department name if departmentId was provided
  let departmentName = '';
  if (input.departmentId) {
    const dept = mockDepartments.find(d => d.id === input.departmentId);
    if (dept) departmentName = dept.name;
  }

  // 1. Supabase Mode
  if (isSupabaseConfigured()) {
    try {
      const supabase = createAdminClient();

      if (input.departmentId) {
        const { data: deptData } = await supabase.from('departments').select('name').eq('id', input.departmentId).single();
        if (deptData?.name) departmentName = deptData.name;
      }

      // Create auth user with temporary password
      const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
        email: normalizedEmail,
        password: temporaryPassword,
        email_confirm: true,
      });

      if (authErr && !authErr.message.includes('already exists') && !authErr.message.includes('already been registered')) {
        return { success: false, error: authErr.message };
      }

      let userId = authData?.user?.id;
      if (!userId && (authErr?.message.includes('already exists') || authErr?.message.includes('already been registered'))) {
        const list = await supabase.auth.admin.listUsers();
        userId = list.data.users.find((u: any) => u.email?.toLowerCase() === normalizedEmail)?.id;
        if (userId) {
          // Ensure existing auth account gets the new temporary password and is confirmed
          await supabase.auth.admin.updateUserById(userId, {
            password: temporaryPassword,
            email_confirm: true,
          });
        }
      }

      if (!userId) {
        return { success: false, error: 'Could not create or find auth user in Supabase.' };
      }

      // Create or update profile with must_change_password: true.
      // This one profile is also the HOD's faculty account: faculty lists, course allocation,
      // timetable and attendance all accept role 'hod', so no second login is needed.
      const { error: profileErr } = await supabase.from('profiles').upsert({
        id: userId,
        full_name: input.name,
        email: normalizedEmail,
        phone: phone || null,
        designation: 'Head of Department',
        role: 'hod',
        department_id: input.departmentId || null,
        status: 'active',
        must_change_password: true,
      });

      if (profileErr) {
        return { success: false, error: profileErr.message };
      }

      // If department selected, automatically assign as HOD of that department
      if (input.departmentId) {
        await supabase.from('departments').update({ hod_id: userId }).eq('id', input.departmentId);
      }

      // Send credentials email to HOD's original email address
      const emailResult = await sendHodCredentialsEmail({
        name: input.name,
        email: normalizedEmail,
        temporaryPassword,
        departmentName,
        loginUrl: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/hod/login`,
      });

      return { 
        success: true, 
        hod: {
          id: userId,
          name: input.name,
          email: normalizedEmail,
          temporaryPassword,
          departmentName,
        },
        emailResult,
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to create HOD in Supabase.' };
    }
  }

  // 2. Local / Development Mode
  const newId = `usr-hod-${Date.now()}`;
  const newHodUser: User = {
    id: newId,
    name: input.name,
    email: normalizedEmail,
    role: 'hod',
    phone,
    departmentId: input.departmentId,
    departmentName: departmentName || undefined,
    createdAt: new Date().toISOString(),
    isActive: true,
    mustChangePassword: true,
  };

  // Add to mockUsers
  const existingIdx = mockUsers.findIndex(u => u.email.toLowerCase() === normalizedEmail);
  if (existingIdx !== -1) {
    mockUsers[existingIdx] = { ...mockUsers[existingIdx], ...newHodUser };
  } else {
    mockUsers.unshift(newHodUser);
  }

  // Store in local accounts registry for local auth & password change
  registerLocalAccount({
    id: newId,
    email: normalizedEmail,
    name: input.name,
    password: temporaryPassword,
    role: 'hod',
    mustChangePassword: true,
    phone,
    departmentId: input.departmentId,
    departmentName,
  });

  // Faculty account with the same details (same id), so the HOD can take classes and post attendance
  const facultyRecord = {
    id: newId,
    userId: newId,
    name: input.name,
    email: normalizedEmail,
    phone,
    departmentId: input.departmentId || '',
    departmentName: departmentName || '',
    designation: 'Head of Department',
    specialization: 'General',
    joiningDate: new Date().toISOString().split('T')[0],
    isActive: true,
    courseIds: [] as string[],
    counselingStudentIds: [] as string[],
  };
  const facultyIdx = mockFaculty.findIndex(f => f.email.toLowerCase() === normalizedEmail);
  if (facultyIdx !== -1) mockFaculty[facultyIdx] = { ...mockFaculty[facultyIdx], ...facultyRecord };
  else mockFaculty.unshift(facultyRecord);

  // If department specified, assign in mockDepartments
  if (input.departmentId) {
    const deptIdx = mockDepartments.findIndex(d => d.id === input.departmentId);
    if (deptIdx !== -1) {
      mockDepartments[deptIdx].hodId = newId;
      mockDepartments[deptIdx].hodName = input.name;
    }
  }

  // Dispatch credentials email to original email address
  const emailResult = await sendHodCredentialsEmail({
    name: input.name,
    email: normalizedEmail,
    temporaryPassword,
    departmentName,
    loginUrl: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/hod/login`,
  });

  return { 
    success: true, 
    hod: {
      id: newId,
      name: input.name,
      email: normalizedEmail,
      temporaryPassword,
      departmentName,
    },
    emailResult,
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Permanently deletes a user from Supabase Auth & Database (or local fallback),
 * clears department HOD assignment if applicable, and sends account removal email to the user.
 * Admin only.
 */
export async function deleteAdminUserAction(auth: Auth, userId: string) {
  const denied = await admin(auth);
  if (denied) return { success: false, error: denied };
  if (!userId) {
    return { success: false, error: 'User ID is required' };
  }

  // 1. Supabase Mode
  if (isSupabaseConfigured()) {
    if (!UUID_REGEX.test(userId)) {
      return {
        success: false,
        error: 'This is a stale demo/local record (not in Supabase). Refresh the page and sign in again to load live database users.',
      };
    }

    try {
      const supabase = createAdminClient();

      // Retrieve user info first for notification
      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      const userName = profile?.full_name || 'User';
      const userEmail = profile?.email || '';
      const userRole = profile?.role || 'user';

      // Clear any department HOD, course allocation, or course faculty references for this user
      const { error: deptErr } = await supabase
        .from('departments')
        .update({ hod_id: null })
        .eq('hod_id', userId);
      if (deptErr) {
        return { success: false, error: `Could not unassign user from department: ${deptErr.message}` };
      }

      await supabase
        .from('course_allocations')
        .delete()
        .eq('faculty_id', userId);

      await supabase
        .from('courses')
        .update({ faculty_id: null })
        .eq('faculty_id', userId);

      // Free the students this user counselled (and drop their own counsellor link if a student)
      await supabase.from('counselling_assignments').delete().eq('counsellor_id', userId);
      await supabase.from('counselling_assignments').delete().eq('student_id', userId);

      // Delete from profiles table
      const { error: profileErr } = await supabase
        .from('profiles')
        .delete()
        .eq('id', userId);

      if (profileErr) {
        return { success: false, error: `Could not delete profile: ${profileErr.message}` };
      }

      // Delete from Supabase Auth (auth.users)
      const { error: authErr } = await supabase.auth.admin.deleteUser(userId);
      if (authErr && !/not found|does not exist/i.test(authErr.message)) {
        return { success: false, error: `Profile removed, but auth deletion failed: ${authErr.message}` };
      }

      // Send deletion notice email to original email address if email exists
      let emailResult = null;
      if (userEmail) {
        emailResult = await sendAccountDeletedEmail({
          name: userName,
          email: userEmail,
          role: userRole,
        });
      }

      return {
        success: true,
        deletedUser: { id: userId, name: userName, email: userEmail, role: userRole },
        emailResult,
      };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to delete user from database' };
    }
  }

  // 2. Local / Development Mode
  const existingIdx = mockUsers.findIndex(u => u.id === userId);
  let userName = 'User';
  let userEmail = '';
  let userRole = 'user';

  if (existingIdx !== -1) {
    const u = mockUsers[existingIdx];
    userName = u.name;
    userEmail = u.email;
    userRole = u.role;
    mockUsers.splice(existingIdx, 1);
  }

  // Remove from local accounts registry
  deleteLocalAccount(userId);
  if (userEmail) {
    deleteLocalAccount(userEmail);
  }

  // Remove the HOD's linked faculty record
  const facIdx = mockFaculty.findIndex(f => f.userId === userId || (userEmail && f.email.toLowerCase() === userEmail.toLowerCase()));
  if (facIdx !== -1) mockFaculty.splice(facIdx, 1);

  // Clear from mock departments if this user was an HOD
  mockDepartments.forEach(dept => {
    if (dept.hodId === userId) {
      dept.hodId = undefined;
      dept.hodName = undefined;
    }
  });

  // Send deletion notice email to original email address
  let emailResult = null;
  if (userEmail) {
    emailResult = await sendAccountDeletedEmail({
      name: userName,
      email: userEmail,
      role: userRole,
    });
  }

  return {
    success: true,
    deletedUser: { id: userId, name: userName, email: userEmail, role: userRole },
    emailResult,
  };
}

/**
 * Returns current email provider and status. Admin only.
 */
export async function getEmailStatusAction(auth: Auth) {
  const denied = await admin(auth);
  if (denied) return { success: false as const, error: denied };
  return { success: true as const, ...getEmailTransportInfo() };
}

/**
 * Sends a test email to verify that emails reach original inboxes. Admin only.
 */
export async function sendTestEmailAction(auth: Auth, email: string): Promise<SendEmailResult> {
  const denied = await admin(auth);
  if (denied) return { success: false, mode: 'development' as const, recipient: '', error: denied, statusMessage: denied };
  if (!email?.trim()) {
    return {
      success: false,
      mode: 'development' as const,
      recipient: '',
      error: 'Recipient email address is required.',
      statusMessage: 'Recipient email address is required.',
    };
  }
  return sendTestEmail(email.trim());
}
