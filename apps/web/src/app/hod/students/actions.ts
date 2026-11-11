'use server';

import { createAdminClient, isSupabaseConfigured, registerLocalAccount } from '@eduverse/api';
import { sendRawMail, sendStudentCredentialsEmail } from '../../../lib/email-service';
import { mockStudents } from '@eduverse/api/src/mock-data';

function generatePassword() {
  return 'Stu@' + Math.random().toString(36).substring(2, 7).toUpperCase() + '!';
}

export async function addStudentAction(input: {
  name: string;
  email: string;
  phone: string;
  departmentId: string;
  rollNumber: string;
  academicYear: number;
  section: string;
}) {
  const password = generatePassword();
  const normalizedEmail = input.email.trim().toLowerCase();
  
  if (isSupabaseConfigured()) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.departmentId);
    if (!isUuid) return { success: false, error: 'Cannot insert: Invalid department ID.' };
    
    const supabase = createAdminClient();
    
    const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
      email: normalizedEmail,
      password: password,
      email_confirm: true,
    });
    
    let userId = authData?.user?.id;
    
    if (authErr) {
      if (authErr.message.includes('already been registered') || authErr.message.includes('already exists')) {
        const { data: existing } = await supabase.from('profiles').select('id').eq('email', normalizedEmail).single();
        if (existing) {
          userId = existing.id;
          await supabase.auth.admin.updateUserById(userId, { password });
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

    const loginUrl = process.env.NEXT_PUBLIC_APP_URL ? `${process.env.NEXT_PUBLIC_APP_URL}/login` : 'http://localhost:3000/login';
    
    await sendStudentCredentialsEmail({
      name: input.name,
      email: normalizedEmail,
      temporaryPassword: password,
      loginUrl
    }).catch(e => console.error("Failed to send student email:", e));
    
    return { success: true };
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
    return { success: true };
  }
}

export async function addBulkStudentAction(studentList: any[], departmentId: string) {
  let successCount = 0;
  let errors = [];
  
  for (const student of studentList) {
    const res = await addStudentAction({
      name: student.Name || student.name || 'Unknown',
      email: student.Email || student.email,
      phone: student.Phone?.toString() || student.phone?.toString() || '',
      departmentId,
      rollNumber: student['Roll Number'] || student.rollNumber || `TEMP-${Math.floor(Math.random()*1000)}`,
      academicYear: parseInt(student['Academic Year'] || student.academicYear || student.Year || student.year) || 1,
      section: student.Section || student.section || 'A'
    });
    
    if (res.success) {
      successCount++;
    } else {
      errors.push(`${student.Email}: ${res.error}`);
    }
  }
  
  return { success: true, successCount, errors };
}

export async function getStudentsAction(departmentId: string) {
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
      name: p.full_name,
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

export async function deleteStudentAction(userId: string) {
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error: profileErr } = await supabase.from('profiles').delete().eq('id', userId);
    if (profileErr) return { success: false, error: profileErr.message };
    
    const { error: authErr } = await supabase.auth.admin.deleteUser(userId);
    if (authErr) console.error("Auth delete warning:", authErr.message);
    
    return { success: true };
  }
  return { success: true };
}

export async function editStudentAction(input: {
  userId: string;
  name: string;
  phone: string;
  rollNumber: string;
  academicYear: number;
  section: string;
}) {
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error } = await supabase.from('profiles').update({
      full_name: input.name,
      phone: input.phone,
      roll_number: input.rollNumber,
      academic_year: input.academicYear,
      section: input.section
    }).eq('id', input.userId);
    
    if (error) return { success: false, error: error.message };
    return { success: true };
  }
  return { success: true };
}
