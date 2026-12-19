'use server';

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockCourses, mockCourseAllocations } from '@eduverse/api/src/mock-data';

export async function getHodCoursesAction(departmentId: string) {
  if (!departmentId) return [];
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

export async function getCourseAllocationsAction(departmentId: string) {
  if (!departmentId) return [];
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

export async function createCourseAction(input: { departmentId: string; name: string; code: string; credits: number; description: string; semester: number }) {
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error } = await supabase.from('courses').insert({
      department_id: input.departmentId,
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

export async function allocateFacultyAction(input: { courseId: string; facultyId: string; section: string; batch: string }) {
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

export async function removeAllocationAction(allocationId: string) {
  if (isSupabaseConfigured()) {
    const supabase = createAdminClient();
    const { error } = await supabase.from('course_allocations').delete().eq('id', allocationId);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }
  return { success: false, error: 'Supabase not configured' };
}

export async function searchFacultyByEmailAction(email: string) {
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
