import { createClientBrowser, isSupabaseConfigured } from './supabase';
import { Department, User } from '@eduverse/types';
import { ApiResponse } from '@eduverse/types';
import { mockDepartments, mockUsers } from './mock-data';
import { deleteLocalAccount } from './local-accounts';

// Lazy getter for browser client to prevent initialization errors at module evaluation time
let _supabaseClient: ReturnType<typeof createClientBrowser> | null = null;
function getSupabaseClient() {
  if (!_supabaseClient) {
    _supabaseClient = createClientBrowser();
  }
  return _supabaseClient;
}

export async function getAdminDepartments(): Promise<Department[]> {
  if (!isSupabaseConfigured()) {
    return [...mockDepartments];
  }
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('department_stats_view').select('*');
    if (error || !data) {
      console.warn('Supabase query error, falling back to mock departments:', error);
      return [...mockDepartments];
    }
    
    // Also get hod info from departments to map it properly
    const { data: depts } = await supabase.from('departments').select('id, code, hod_id, profiles(full_name)');
    
    return data.map((d: any) => {
      const rawDept = depts?.find(x => x.id === d.department_id);
      return {
        id: d.department_id,
        name: d.department_name,
        code: rawDept?.code || d.department_name.substring(0, 3).toUpperCase(),
        hodName: Array.isArray((rawDept as any)?.profiles)
          ? (rawDept as any)?.profiles[0]?.full_name
          : (rawDept as any)?.profiles?.full_name,
        facultyCount: d.faculty_count || 0,
        studentCount: d.student_count || 0,
      } as Department;
    });
  } catch (err) {
    console.warn('Failed to fetch admin departments from Supabase, using mock data:', err);
    return [...mockDepartments];
  }
}

export async function getAdminUsers(): Promise<User[]> {
  if (!isSupabaseConfigured()) {
    return [...mockUsers];
  }
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('profiles').select('*');
    if (error || !data) {
      console.warn('Supabase query error, falling back to mock users:', error);
      return [...mockUsers];
    }
    return data.map((p: any) => ({
      id: p.id,
      name: p.full_name,
      email: p.email,
      role: p.role,
      departmentId: p.department_id,
      isActive: p.status === 'active',
      createdAt: p.created_at,
    } as User));
  } catch (err) {
    console.warn('Failed to fetch admin users from Supabase, using mock data:', err);
    return [...mockUsers];
  }
}

export async function createAdminDepartment(input: Partial<Department>): Promise<ApiResponse<Department>> {
  if (!isSupabaseConfigured()) {
    const newDept: Department = {
      id: `dept-${Date.now()}`,
      name: input.name || '',
      code: input.code || '',
      facultyCount: 0,
      studentCount: 0,
      courseCount: 0,
      createdAt: new Date().toISOString(),
      isActive: true,
    };
    mockDepartments.push(newDept);
    return { data: newDept, success: true };
  }
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('departments').insert({
      name: input.name!,
      code: input.code!
    }).select().single();
    
    if (error) return { data: null as any, success: false, error: error.message };
    
    return { data: { id: data.id, name: data.name, code: data.code } as Department, success: true };
  } catch (err: any) {
    return { data: null as any, success: false, error: err.message };
  }
}

export async function updateAdminDepartment(id: string, input: Partial<Department>): Promise<ApiResponse<Department>> {
  if (!isSupabaseConfigured()) {
    const idx = mockDepartments.findIndex(d => d.id === id);
    if (idx !== -1) {
      mockDepartments[idx] = { ...mockDepartments[idx], ...input };
      return { data: mockDepartments[idx], success: true };
    }
    return { data: null as any, success: false, error: 'Department not found' };
  }
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('departments').update({
      name: input.name,
      code: input.code,
      hod_id: input.hodId,
    }).eq('id', id).select().single();
    
    if (error) return { data: null as any, success: false, error: error.message };
    
    return { data: { id: data.id, name: data.name, code: data.code, hodId: data.hod_id } as Department, success: true };
  } catch (err: any) {
    return { data: null as any, success: false, error: err.message };
  }
}

export async function deleteAdminDepartment(id: string): Promise<ApiResponse<void>> {
  if (!isSupabaseConfigured()) {
    const idx = mockDepartments.findIndex(d => d.id === id);
    if (idx !== -1) mockDepartments.splice(idx, 1);
    return { data: undefined as any, success: true };
  }
  try {
    const supabase = getSupabaseClient();
    const { error } = await supabase.from('departments').delete().eq('id', id);
    if (error) return { data: undefined as any, success: false, error: error.message };
    return { data: undefined as any, success: true };
  } catch (err: any) {
    return { data: undefined as any, success: false, error: err.message };
  }
}

// User mutations
export async function updateAdminUser(id: string, input: Partial<User>): Promise<ApiResponse<User>> {
  if (!isSupabaseConfigured()) {
    const idx = mockUsers.findIndex(u => u.id === id);
    if (idx !== -1) {
      mockUsers[idx] = { ...mockUsers[idx], ...input };
      return { data: mockUsers[idx], success: true };
    }
    return { data: null as any, success: false, error: 'User not found' };
  }
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('profiles').update({
      full_name: input.name,
      email: input.email,
      role: input.role,
      status: input.isActive ? 'active' : 'inactive'
    }).eq('id', id).select().single();
    
    if (error) return { data: null as any, success: false, error: error.message };
    
    return { data: { id: data.id, name: data.full_name, email: data.email, role: data.role } as User, success: true };
  } catch (err: any) {
    return { data: null as any, success: false, error: err.message };
  }
}

export async function deleteAdminUser(id: string): Promise<ApiResponse<void>> {
  if (!isSupabaseConfigured()) {
    const idx = mockUsers.findIndex(u => u.id === id);
    if (idx !== -1) {
      const email = mockUsers[idx].email;
      mockUsers.splice(idx, 1);
      deleteLocalAccount(id);
      if (email) deleteLocalAccount(email);
    }
    mockDepartments.forEach(dept => {
      if (dept.hodId === id) {
        dept.hodId = undefined;
        dept.hodName = undefined;
      }
    });
    return { data: undefined as any, success: true };
  }
  try {
    const supabase = getSupabaseClient();
    await supabase.from('departments').update({ hod_id: null }).eq('hod_id', id);
    const { error } = await supabase.from('profiles').delete().eq('id', id);
    if (error) return { data: undefined as any, success: false, error: error.message };
    return { data: undefined as any, success: true };
  } catch (err: any) {
    return { data: undefined as any, success: false, error: err.message };
  }
}

export async function getAdminSettings() {
  const fallbackSettings = {
    institution_name: 'EduVerse Institute of Technology',
    academic_year: '2026-2027',
    contact_email: 'admin@eduverse.edu',
    contact_phone: '+1 (555) 019-2834',
    address: '100 University Avenue, Academic City, CA 94016',
  };

  if (!isSupabaseConfigured()) {
    return fallbackSettings;
  }
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('settings').select('*').single();
    if (error || !data) return fallbackSettings;
    return data;
  } catch {
    return fallbackSettings;
  }
}

export async function updateAdminSettings(id: string, updates: any) {
  if (!isSupabaseConfigured()) {
    return { success: true, data: updates };
  }
  try {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.from('settings').update(updates).eq('id', id).select().single();
    if (error) return { success: false, error: error.message };
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}
