'use server';

/**
 * Server actions for Assignments: faculty create/grade, students submit.
 * Targeting (year / sections / department) and identity are enforced server-side.
 * Tables: add_assessment_audience_and_assignments.sql
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockAssignments, mockStudents, mockFaculty } from '@eduverse/api/src/mock-data';
import type { Assignment, Submission } from '@eduverse/types';
import { getViewer, isStaff, visibleToStudent, normalizeSections, type Viewer } from './server-viewer';
import { r2FileLink } from './file-token';
import type { Auth } from './assessments-actions';
import { notifyTargetStudents, notifyUsers, removeNotifications } from './notification-store';

async function syncAssignmentNotification(a: Assignment) {
  if (a.isPublished === false) return removeNotifications(`assignment:${a.id}`);
  await notifyTargetStudents(a, { key: `assignment:${a.id}`, title: 'New assignment', message: `${a.title} • ${a.courseCode}`, category: 'assignment', link: '/student/assignments' });
}

type Result<T> = { success: true; data: T } | { success: false; error: string };

const MIGRATION_HINT =
  'Assignment tables are missing in Supabase. Run packages/api/src/migrations/add_assessment_audience_and_assignments.sql in the Supabase SQL editor.';
const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';

const mockSubs: Submission[] = [];

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }
const dbError = (e: { code?: string; message?: string }) =>
  ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e.code || '') || /does not exist|could not find/i.test(e.message || '')
    ? MIGRATION_HINT
    : e.message || 'Database error';
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function idsFor(userId: string) {
  const ids = new Set<string>([userId]);
  const f = mockFaculty.find(m => m.userId === userId || m.id === userId);
  if (f) { ids.add(f.id); ids.add(f.userId); }
  return ids;
}
function canManage(v: Viewer, a: Assignment) {
  if (!isStaff(v)) return false;
  if (idsFor(v.id).has(a.facultyId) || v.role === 'admin') return true;
  return v.role === 'hod' && (!a.departmentId || a.departmentId === v.departmentId);
}

// Files are opened with getAssignmentFileLinkAction (signed, short-lived links), never a fixed URL.
const fileUrl = (_key?: string): string | undefined => undefined;

function rowToAssignment(r: any, counts?: { total: number; evaluated: number }): Assignment {
  return {
    id: r.id, title: r.title, description: r.description || '',
    courseId: r.course_id || '', courseName: r.course_name || '', courseCode: r.course_code || '',
    facultyId: r.faculty_id || '', facultyName: r.faculty_name || '',
    deadline: r.deadline, maxMarks: r.max_marks ?? 100, allowLate: r.allow_late ?? true,
    isPublished: r.is_published ?? true,
    referenceFileKey: r.reference_file_key || undefined,
    referenceFileName: r.reference_file_name || undefined,
    referenceFileUrl: fileUrl(r.reference_file_key),
    createdAt: r.created_at, totalSubmissions: counts?.total ?? 0, evaluatedCount: counts?.evaluated ?? 0,
    batch: '', section: '',
    academicYear: r.academic_year ?? undefined,
    sections: Array.isArray(r.sections) ? r.sections : [],
    departmentId: r.department_id || undefined,
  };
}

function rowToSubmission(r: any): Submission {
  return {
    id: r.id, assignmentId: r.assignment_id, studentId: r.student_id,
    studentName: r.student_name || 'Student', rollNumber: r.roll_number || '', section: r.section || undefined,
    textContent: r.text_content || undefined,
    fileKey: r.file_key || undefined, fileName: r.file_name || undefined,
    fileSize: r.file_size ? Number(r.file_size) : undefined, fileUrl: fileUrl(r.file_key),
    submittedAt: r.submitted_at, status: r.status,
    marks: r.marks ?? undefined, feedback: r.feedback || undefined,
    evaluatedAt: r.evaluated_at || undefined, evaluatedBy: r.evaluated_by || undefined,
  };
}

async function loadAssignment(id: string): Promise<Assignment | null> {
  const supabase = db();
  if (!supabase) return mockAssignments.find(a => a.id === id) || null;
  const { data } = await supabase.from('assignments').select('*').eq('id', id).maybeSingle();
  return data ? rowToAssignment(data) : null;
}

async function loadAll(): Promise<Assignment[] | { error: string }> {
  const supabase = db();
  if (!supabase) {
    return mockAssignments.map(a => {
      const subs = mockSubs.filter(s => s.assignmentId === a.id);
      return { ...a, totalSubmissions: subs.length || a.totalSubmissions, evaluatedCount: subs.filter(s => s.status === 'evaluated').length || a.evaluatedCount };
    });
  }
  const { data, error } = await supabase.from('assignments').select('*').order('deadline', { ascending: true });
  if (error || !data) return { error: dbError(error!) };
  const counts = new Map<string, { total: number; evaluated: number }>();
  if (data.length) {
    const { data: subs } = await supabase.from('assignment_submissions').select('assignment_id, status').in('assignment_id', data.map((r: any) => r.id));
    subs?.forEach((s: any) => {
      const c = counts.get(s.assignment_id) || { total: 0, evaluated: 0 };
      c.total++; if (s.status === 'evaluated') c.evaluated++;
      counts.set(s.assignment_id, c);
    });
  }
  return data.map((r: any) => rowToAssignment(r, counts.get(r.id)));
}

export interface StudentAssignment extends Assignment {
  mySubmission?: Submission;
}

/** Staff: only the assignments they created. Student: published ones for their year & section, with their submission. */
export async function listAssignmentsAction(auth: Auth): Promise<Result<StudentAssignment[]>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const all = await loadAll();
  if ('error' in all) return { success: false, error: all.error };

  if (v.role !== 'student') {
    const ids = idsFor(v.id);
    // Only the creator sees their assignments (an HOD in the Faculty view too); admins see everything
    const scoped = v.role === 'admin' ? all : all.filter(a => ids.has(a.facultyId));
    return { success: true, data: scoped };
  }

  const visible = all.filter(a => a.isPublished !== false && visibleToStudent(a, v));
  const mine = await mySubmissions(v.id);
  return {
    success: true,
    data: visible.map(a => ({ ...a, totalSubmissions: 0, evaluatedCount: 0, mySubmission: mine.find(s => s.assignmentId === a.id) })),
  };
}

async function mySubmissions(studentId: string): Promise<Submission[]> {
  const supabase = db();
  if (!supabase) return mockSubs.filter(s => s.studentId === studentId);
  const { data } = await supabase.from('assignment_submissions').select('*').eq('student_id', studentId);
  return (data || []).map(rowToSubmission);
}

export async function saveAssignmentAction(auth: Auth, input: Assignment): Promise<Result<Assignment>> {
  const v = await getViewer(auth.token, auth.local);
  if (!isStaff(v)) return { success: false, error: NOT_SIGNED_IN };
  if (!input.title.trim()) return { success: false, error: 'Title is required' };
  if (!input.courseId) return { success: false, error: 'Select a course' };
  if (!input.academicYear) return { success: false, error: 'Select the year this assignment is for' };
  if (!input.deadline || isNaN(new Date(input.deadline).getTime())) return { success: false, error: 'Set a valid deadline' };
  if (!input.maxMarks || input.maxMarks < 1) return { success: false, error: 'Max marks must be at least 1' };

  let existing: Assignment | null = null;
  if (input.id) {
    existing = await loadAssignment(input.id);
    if (!existing || !canManage(v!, existing)) return { success: false, error: 'Assignment not found' };
  }
  // The reference file must be one this user uploaded (or the one already attached)
  if (input.referenceFileKey && input.referenceFileKey !== existing?.referenceFileKey
      && !input.referenceFileKey.startsWith(`assignments/${v!.id}/`)) {
    return { success: false, error: 'Invalid reference file. Please attach it again.' };
  }

  const row = {
    title: input.title.trim(), description: input.description?.trim() || '',
    course_id: input.courseId, course_name: input.courseName, course_code: input.courseCode,
    faculty_id: existing?.facultyId || v!.id, faculty_name: existing?.facultyName || v!.name,
    deadline: new Date(input.deadline).toISOString(), max_marks: Math.round(input.maxMarks),
    allow_late: input.allowLate ?? true, is_published: input.isPublished ?? true,
    reference_file_key: input.referenceFileKey || null, reference_file_name: input.referenceFileName || null,
    academic_year: input.academicYear, sections: normalizeSections(input.sections),
    department_id: existing?.departmentId || v!.departmentId || null,
    updated_at: new Date().toISOString(),
  };

  const supabase = db();
  if (supabase) {
    const { data, error } = input.id
      ? await supabase.from('assignments').update(row).eq('id', input.id).select().single()
      : await supabase.from('assignments').insert(row).select().single();
    if (error) return { success: false, error: dbError(error) };
    const savedAssignment = rowToAssignment(data);
    await syncAssignmentNotification(savedAssignment);
    return { success: true, data: savedAssignment };
  }

  const a = rowToAssignment({ ...row, id: input.id || newId('asg'), created_at: existing?.createdAt || new Date().toISOString() });
  if (input.id) mockAssignments[mockAssignments.findIndex(x => x.id === input.id)] = a;
  else mockAssignments.unshift(a);
  await syncAssignmentNotification(a);
  return { success: true, data: a };
}

export async function deleteAssignmentAction(auth: Auth, id: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  const a = await loadAssignment(id);
  if (!v || !a || !canManage(v, a)) return { success: false, error: 'Assignment not found' };
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from('assignments').delete().eq('id', id);
    if (error) return { success: false, error: dbError(error) };
  } else {
    mockAssignments.splice(mockAssignments.findIndex(x => x.id === id), 1);
    for (let i = mockSubs.length - 1; i >= 0; i--) if (mockSubs[i].assignmentId === id) mockSubs.splice(i, 1);
  }
  await removeNotifications(`assignment:${id}`);
  return { success: true, data: null };
}

export interface RosterStudent { id: string; name: string; rollNumber: string; section: string }

/** Faculty: submissions plus the class roster (to see who hasn't submitted). */
export async function getAssignmentSubmissionsAction(auth: Auth, assignmentId: string): Promise<Result<{ submissions: Submission[]; roster: RosterStudent[] }>> {
  const v = await getViewer(auth.token, auth.local);
  const a = await loadAssignment(assignmentId);
  if (!v || !a || !canManage(v, a)) return { success: false, error: 'Assignment not found' };

  const supabase = db();
  if (supabase) {
    const { data: subs, error } = await supabase.from('assignment_submissions').select('*').eq('assignment_id', assignmentId).order('submitted_at', { ascending: false });
    if (error) return { success: false, error: dbError(error) };
    let q = supabase.from('profiles').select('id, full_name, roll_number, section').eq('role', 'student');
    if (a.departmentId) q = q.eq('department_id', a.departmentId);
    if (a.academicYear) q = q.eq('academic_year', a.academicYear);
    const { data: students } = await q.order('roll_number');
    const roster = (students || [])
      .map((s: any) => ({ id: s.id, name: s.full_name, rollNumber: s.roll_number || '', section: String(s.section || '').toUpperCase() }))
      .filter((s: RosterStudent) => !a.sections?.length || a.sections.includes(s.section));
    return { success: true, data: { submissions: (subs || []).map(rowToSubmission), roster } };
  }

  const roster = mockStudents
    .filter(s => (!a.academicYear || Math.ceil(s.semester / 2) === a.academicYear) && (!a.sections?.length || a.sections.includes(s.section.toUpperCase())))
    .map(s => ({ id: s.userId, name: s.name, rollNumber: s.rollNumber, section: s.section }));
  return { success: true, data: { submissions: mockSubs.filter(s => s.assignmentId === assignmentId), roster } };
}

export async function gradeSubmissionAction(auth: Auth, input: { submissionId: string; marks: number; feedback: string }): Promise<Result<Submission>> {
  const v = await getViewer(auth.token, auth.local);
  if (!isStaff(v)) return { success: false, error: NOT_SIGNED_IN };

  const supabase = db();
  const current = supabase
    ? await supabase.from('assignment_submissions').select('*').eq('id', input.submissionId).maybeSingle().then((r: { data: any }) => (r.data ? rowToSubmission(r.data) : null))
    : mockSubs.find(s => s.id === input.submissionId) || null;
  if (!current) return { success: false, error: 'Submission not found' };
  const a = await loadAssignment(current.assignmentId);
  if (!a || !canManage(v!, a)) return { success: false, error: 'Submission not found' };
  if (!Number.isFinite(input.marks) || input.marks < 0 || input.marks > a.maxMarks) {
    return { success: false, error: `Marks must be between 0 and ${a.maxMarks}` };
  }

  const notifyGraded = (marks: number) => notifyUsers([{ id: current.studentId, role: 'student' }], {
    key: `grade:${current.id}`, title: 'Assignment graded', message: `${a.title}: ${marks}/${a.maxMarks}`, category: 'grade', link: '/student/assignments', replace: true,
  });
  const patch = { marks: Math.round(input.marks * 10) / 10, feedback: input.feedback.trim(), status: 'evaluated', evaluated_at: new Date().toISOString(), evaluated_by: v!.id };
  if (supabase) {
    const { data, error } = await supabase.from('assignment_submissions').update(patch).eq('id', input.submissionId).select().single();
    if (error) return { success: false, error: dbError(error) };
    await notifyGraded(patch.marks);
    return { success: true, data: rowToSubmission(data) };
  }
  await notifyGraded(patch.marks);
  Object.assign(current, { marks: patch.marks, feedback: patch.feedback, status: 'evaluated', evaluatedAt: patch.evaluated_at, evaluatedBy: v!.id });
  return { success: true, data: current };
}

/** Student: submit or resubmit (allowed until graded; after the deadline only if late submissions are allowed). */
export async function submitAssignmentAction(auth: Auth, input: {
  assignmentId: string;
  textContent?: string;
  fileKey?: string;
  fileName?: string;
  fileSize?: number;
}): Promise<Result<Submission>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (v.role !== 'student') return { success: false, error: 'Only students can submit assignments' };
  const a = await loadAssignment(input.assignmentId);
  if (!a || a.isPublished === false || !visibleToStudent(a, v)) return { success: false, error: 'Assignment not found' };
  if (!input.textContent?.trim() && !input.fileKey) return { success: false, error: 'Attach a file or write your answer' };
  if (input.fileKey && !input.fileKey.startsWith(`assignments/${v.id}/`)) return { success: false, error: 'Invalid file' };

  const late = Date.now() > new Date(a.deadline).getTime();
  if (late && a.allowLate === false) return { success: false, error: 'The deadline has passed and late submissions are not allowed' };

  const existing = (await mySubmissions(v.id)).find(s => s.assignmentId === a.id);
  if (existing?.status === 'evaluated') return { success: false, error: 'This submission has already been graded' };

  const row = {
    assignment_id: a.id, student_id: v.id, student_name: v.name, roll_number: v.rollNumber || '', section: v.section || '',
    text_content: input.textContent?.trim() || null,
    file_key: input.fileKey || null, file_name: input.fileName || null, file_size: input.fileSize || null,
    status: late ? 'late' : 'submitted', submitted_at: new Date().toISOString(),
    marks: null, feedback: null, evaluated_at: null, evaluated_by: null,
  };

  const notifyFaculty = () => notifyUsers([{ id: a.facultyId, role: 'faculty' }], {
    key: `submission:${a.id}`, title: 'New assignment submission', message: `${v.name} submitted "${a.title}"`, category: 'assignment', link: '/faculty/assignments', replace: true,
  });

  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('assignment_submissions').upsert(row, { onConflict: 'assignment_id,student_id' }).select().single();
    if (error) return { success: false, error: dbError(error) };
    await notifyFaculty();
    return { success: true, data: rowToSubmission(data) };
  }
  const sub = rowToSubmission({ ...row, id: existing?.id || newId('sub') });
  if (existing) mockSubs[mockSubs.findIndex(s => s.id === existing.id)] = sub;
  else mockSubs.push(sub);
  await notifyFaculty();
  return { success: true, data: sub };
}

/**
 * A short-lived link to an assignment file: a faculty reference file (its managers, and the
 * students it is published to) or a student's submitted file (that student and the
 * assignment's managers). Anyone may also open a file they uploaded themselves.
 */
export async function getAssignmentFileLinkAction(
  auth: Auth,
  key: string,
  opts: { download?: boolean } = {},
): Promise<Result<{ url: string }>> {
  const v = await getViewer(auth?.token, auth?.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  key = String(key || '');
  const notFound = { success: false as const, error: 'File not found, or you do not have access to it.' };
  if (!key.startsWith('assignments/')) return notFound;

  let allowed = key.startsWith(`assignments/${v.id}/`);
  let name: string | undefined;
  const supabase = db();

  if (!allowed) {
    const subs: Submission[] = supabase
      ? ((await supabase.from('assignment_submissions').select('*').eq('file_key', key)).data || []).map(rowToSubmission)
      : mockSubs.filter(s => s.fileKey === key);
    for (const sub of subs) {
      if (sub.studentId === v.id) { allowed = true; name = sub.fileName; break; }
      const a = await loadAssignment(sub.assignmentId);
      if (a && canManage(v, a)) { allowed = true; name = sub.fileName; break; }
    }
  }
  if (!allowed) {
    const refs: Assignment[] = supabase
      ? ((await supabase.from('assignments').select('*').eq('reference_file_key', key)).data || []).map((r: any) => rowToAssignment(r))
      : mockAssignments.filter(a => a.referenceFileKey === key);
    for (const a of refs) {
      const ok = v.role === 'student' ? a.isPublished !== false && visibleToStudent(a, v) : canManage(v, a);
      if (ok) { allowed = true; name = a.referenceFileName; break; }
    }
  }
  if (!allowed) return notFound;
  return { success: true, data: { url: r2FileLink(key, v.id, opts.download ? 'download' : 'inline', name) } };
}
