'use server';

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockCourses, mockCourseAllocations } from '@eduverse/api/src/mock-data';
import type { Auth } from '../../../lib/assessments-actions';
import { requireHod, courseInDepartment, allocationInDepartment, isFacultyMember, NOT_IN_DEPARTMENT } from '../../../lib/caller-guard';

/** HOD only: the courses of the calling HOD's department. */
export async function getHodCoursesAction(auth: Auth) {
  const g = await requireHod(auth);
  if (!g.ok) return [];
  const departmentId = g.viewer.departmentId!;
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('courses')
      .select('*')
      .eq('department_id', departmentId);
    if (error || !data) return [];
    return data;
  }
  return mockCourses.filter(c => c.departmentId === departmentId);
}

/** HOD only: the course allocations of the calling HOD's department. */
export async function getCourseAllocationsAction(auth: Auth) {
  const g = await requireHod(auth);
  if (!g.ok) return [];
  const departmentId = g.viewer.departmentId!;
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    // Join with profiles to get faculty name, and courses to filter by department
    const { data, error } = await supabase
      .from('course_allocations')
      .select(`
        *,
        faculty:profiles!course_allocations_faculty_id_fkey(full_name, email),
        course:courses!inner(department_id, name, code)
      `)
      .eq('course.department_id', departmentId);
      
    if (error || !data) return [];
    
    return data.map((alloc: any) => ({
      id: alloc.id,
      courseId: alloc.course_id,
      courseName: alloc.course.name,
      courseCode: alloc.course.code,
      facultyId: alloc.faculty_id,
      facultyName: alloc.faculty?.full_name || 'Unknown',
      batch: alloc.batch || '2024',
      section: alloc.section || 'A',
      semester: alloc.semester || 3,
      academicYear: alloc.academic_year || '2024-25'
    }));
  }
  return mockCourseAllocations.filter(a => mockCourses.find(c => c.id === a.courseId)?.departmentId === departmentId);
}

/** HOD only. The course is created in the calling HOD's department. */
export async function createCourseAction(auth: Auth, input: { departmentId?: string; name: string; code: string; credits: number; description: string; semester: number }) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  if (!input?.name?.trim() || !input?.code?.trim()) return { success: false, error: 'Course name and code are required.' };
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error } = await supabase.from('courses').insert({
      department_id: g.viewer.departmentId!,
      name: input.name,
      code: input.code,
      credits: input.credits,
      description: input.description,
      semester: input.semester
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  }
  return { success: false, error: 'Supabase not configured' };
}

/**
 * HOD only. The course must belong to the HOD's department. The faculty member may come from any
 * department (cross-department teaching), but must be a faculty member or HOD.
 */
export async function allocateFacultyAction(auth: Auth, input: { courseId: string; facultyId: string; section: string; batch: string }) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  if (!input?.courseId || !input?.facultyId) return { success: false, error: 'Course and faculty are required.' };
  if (!(await courseInDepartment(input.courseId, g.viewer.departmentId!))) return { success: false, error: NOT_IN_DEPARTMENT };
  if (!(await isFacultyMember(input.facultyId))) return { success: false, error: 'That user is not a faculty member.' };
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error } = await supabase.from('course_allocations').insert({
      course_id: input.courseId,
      faculty_id: input.facultyId,
      section: input.section,
      batch: input.batch,
      semester: 3,
      academic_year: '2024-25'
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  }
  return { success: false, error: 'Supabase not configured' };
}

/** HOD only, and only for an allocation of a course in the HOD's department. */
export async function removeAllocationAction(auth: Auth, allocationId: string) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  if (!(await allocationInDepartment(allocationId, g.viewer.departmentId!))) return { success: false, error: NOT_IN_DEPARTMENT };
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error } = await supabase.from('course_allocations').delete().eq('id', allocationId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }
  return { success: false, error: 'Supabase not configured' };
}

/** HOD only. Finds a faculty member of any department, to allocate across departments. */
export async function searchFacultyByEmailAction(auth: Auth, email: string) {
  const g = await requireHod(auth);
  if (!g.ok) return { success: false, error: g.error };
  if (!email?.trim()) return { success: false, error: 'Enter an email' };
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, department_id, role')
      .eq('email', email.trim().toLowerCase())
      .single();
      
    if (error || !data) return { success: false, error: 'Faculty not found with this email' };
    if (data.role !== 'faculty' && data.role !== 'hod') return { success: false, error: 'User found is not a faculty member' };
    
    return { success: true, faculty: data };
  }
  return { success: false, error: 'Supabase not configured' };
}
