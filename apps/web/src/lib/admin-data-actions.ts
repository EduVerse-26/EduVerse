'use server';

/**
 * Admin data (departments, users, settings) read and written on the server with the service key,
 * after checking the caller is an admin. The browser cannot read other users' profiles directly
 * (database row security), which is why these pages used to show partial or sample data.
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockDepartments, mockUsers } from '@eduverse/api/src/mock-data';
import type { Department, User } from '@eduverse/types';
import { getViewer } from './server-viewer';
import type { Auth } from './assessments-actions';

type Result<T> = { success: true; data: T } | { success: false; error: string };
const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const ADMIN_ONLY = 'Only admins can do this.';

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }

async function admin(auth: Auth): Promise<string | null> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return NOT_SIGNED_IN;
  return v.role === 'admin' ? null : ADMIN_ONLY;
}

export interface AdminSettings { id?: string; institution_name: string; academic_year: string; contact_email: string; contact_phone: string; address: string }

const DEFAULT_SETTINGS: AdminSettings = {
  institution_name: 'EduVerse Institute of Technology', academic_year: '2026-2027',
  contact_email: '', contact_phone: '', address: '',
};

/** Departments with HOD and live faculty / student / course counts. */
export async function listDepartmentsAction(auth: Auth): Promise<Result<Department[]>> {
  const err = await admin(auth);
  if (err) return { success: false, error: err };
  const supabase = db();
  if (!supabase) return { success: true, data: [...mockDepartments] };
  const [{ data: depts, error }, { data: people }, { data: courses }] = await Promise.all([
    supabase.from('departments').select('id, name, code, hod_id, created_at').order('name'),
    supabase.from('profiles').select('id, full_name, role, department_id'),
    supabase.from('courses').select('id, department_id'),
  ]);
  if (error) return { success: false, error: error.message };
  const ppl = people || [];
  return {
    success: true,
    data: (depts || []).map((d: any) => {
      const hod = ppl.find((p: any) => p.id === d.hod_id) || ppl.find((p: any) => p.role === 'hod' && p.department_id === d.id);
      return {
        id: d.id, name: d.name, code: d.code || String(d.name || '').slice(0, 3).toUpperCase(),
        hodId: hod?.id, hodName: hod?.full_name,
        facultyCount: ppl.filter((p: any) => p.role === 'faculty' && p.department_id === d.id).length,
        studentCount: ppl.filter((p: any) => p.role === 'student' && p.department_id === d.id).length,
        courseCount: (courses || []).filter((c: any) => c.department_id === d.id).length,
        createdAt: d.created_at, isActive: true,
      } as Department;
    }),
  };
}

/** Every user (all roles), newest first. */
export async function listUsersAction(auth: Auth): Promise<Result<User[]>> {
  const err = await admin(auth);
  if (err) return { success: false, error: err };
  const supabase = db();
  if (!supabase) return { success: true, data: [...mockUsers] };
  const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
  if (error) return { success: false, error: error.message };
  return {
    success: true,
    data: (data || []).map((p: any) => ({
      id: p.id, name: p.full_name || '', email: p.email || '', role: p.role, departmentId: p.department_id || undefined,
      phone: p.phone || undefined, isActive: (p.status || 'active') === 'active', createdAt: p.created_at,
      mustChangePassword: Boolean(p.must_change_password),
    } as User)),
  };
}

export async function createDepartmentAction(auth: Auth, input: { name: string; code: string }): Promise<Result<Department>> {
  const err = await admin(auth);
  if (err) return { success: false, error: err };
  const name = String(input.name || '').trim(), code = String(input.code || '').trim().toUpperCase();
  if (!name || !code) return { success: false, error: 'Enter a department name and code.' };
  const supabase = db();
  if (!supabase) {
    const d = { id: `dept-${Date.now()}`, name, code, facultyCount: 0, studentCount: 0, courseCount: 0, createdAt: new Date().toISOString(), isActive: true } as Department;
    mockDepartments.push(d);
    return { success: true, data: d };
  }
  const { data: clash } = await supabase.from('departments').select('id').ilike('code', code).limit(1);
  if (clash?.length) return { success: false, error: `A department with code ${code} already exists.` };
  const { data, error } = await supabase.from('departments').insert({ name, code }).select().single();
  if (error) return { success: false, error: error.message };
  return { success: true, data: { id: data.id, name: data.name, code: data.code, facultyCount: 0, studentCount: 0, courseCount: 0 } as Department };
}

/** Rename a department and/or set its HOD (hodId null clears it). */
export async function updateDepartmentAction(auth: Auth, id: string, input: { name?: string; code?: string; hodId?: string | null }): Promise<Result<null>> {
  const err = await admin(auth);
  if (err) return { success: false, error: err };
  const supabase = db();
  if (!supabase) {
    const d = mockDepartments.find(x => x.id === id);
    if (!d) return { success: false, error: 'Department not found.' };
    Object.assign(d, { ...(input.name ? { name: input.name } : {}), ...(input.code ? { code: input.code } : {}), ...(input.hodId !== undefined ? { hodId: input.hodId || undefined, hodName: mockUsers.find(u => u.id === input.hodId)?.name } : {}) });
    return { success: true, data: null };
  }
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.code !== undefined) patch.code = input.code.trim().toUpperCase();
  if (input.hodId !== undefined) {
    if (input.hodId) {
      const { data: p } = await supabase.from('profiles').select('role').eq('id', input.hodId).maybeSingle();
      if (!p) return { success: false, error: 'That user was not found.' };
      if (p.role !== 'hod') return { success: false, error: 'Only users with the HOD role can head a department.' };
      // A person heads one department: clear them from any other
      await supabase.from('departments').update({ hod_id: null }).eq('hod_id', input.hodId).neq('id', id);
      await supabase.from('profiles').update({ department_id: id }).eq('id', input.hodId);
    }
    patch.hod_id = input.hodId || null;
  }
  const { error } = await supabase.from('departments').update(patch).eq('id', id);
  if (error) return { success: false, error: error.message };
  return { success: true, data: null };
}

export async function deleteDepartmentAction(auth: Auth, id: string): Promise<Result<null>> {
  const err = await admin(auth);
  if (err) return { success: false, error: err };
  const supabase = db();
  if (!supabase) { const i = mockDepartments.findIndex(d => d.id === id); if (i !== -1) mockDepartments.splice(i, 1); return { success: true, data: null }; }
  const { count } = await supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('department_id', id).in('role', ['faculty', 'student']);
  if (count) return { success: false, error: `This department still has ${count} faculty/student account${count === 1 ? '' : 's'}. Move or remove them first.` };
  const { error } = await supabase.from('departments').delete().eq('id', id);
  if (error) return { success: false, error: error.message };
  return { success: true, data: null };
}

export async function updateUserAction(auth: Auth, id: string, input: Partial<Pick<User, 'name' | 'role' | 'isActive' | 'departmentId'>>): Promise<Result<null>> {
  const err = await admin(auth);
  if (err) return { success: false, error: err };
  const supabase = db();
  if (!supabase) { const u = mockUsers.find(x => x.id === id); if (!u) return { success: false, error: 'User not found.' }; Object.assign(u, input); return { success: true, data: null }; }
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.full_name = input.name;
  if (input.role !== undefined) patch.role = input.role;
  if (input.isActive !== undefined) patch.status = input.isActive ? 'active' : 'inactive';
  if (input.departmentId !== undefined) patch.department_id = input.departmentId || null;
  const { error } = await supabase.from('profiles').update(patch).eq('id', id);
  if (error) return { success: false, error: error.message };
  return { success: true, data: null };
}

export async function getSettingsAction(auth: Auth): Promise<Result<AdminSettings>> {
  const err = await admin(auth);
  if (err) return { success: false, error: err };
  const supabase = db();
  if (!supabase) return { success: true, data: DEFAULT_SETTINGS };
  const { data } = await supabase.from('settings').select('*').limit(1).maybeSingle();
  return { success: true, data: data ? { ...DEFAULT_SETTINGS, ...data } : DEFAULT_SETTINGS };
}

export async function updateSettingsAction(auth: Auth, input: Partial<AdminSettings>): Promise<Result<AdminSettings>> {
  const err = await admin(auth);
  if (err) return { success: false, error: err };
  const supabase = db();
  const fields = {
    institution_name: input.institution_name, academic_year: input.academic_year,
    contact_email: input.contact_email, contact_phone: input.contact_phone, address: input.address,
  };
  const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  if (!supabase) return { success: true, data: { ...DEFAULT_SETTINGS, ...clean } };
  const { data: existing } = await supabase.from('settings').select('id').limit(1).maybeSingle();
  const res = existing
    ? await supabase.from('settings').update({ ...clean, updated_at: new Date().toISOString() }).eq('id', existing.id).select().single()
    : await supabase.from('settings').insert(clean).select().single();
  if (res.error) return { success: false, error: res.error.message };
  return { success: true, data: { ...DEFAULT_SETTINGS, ...res.data } };
}
