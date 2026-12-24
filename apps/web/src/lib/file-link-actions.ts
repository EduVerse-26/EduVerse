'use server';

/**
 * Signed links for learning-resource files. The caller must be signed in and allowed to see the
 * resource; the link then works for a few minutes (see file-token.ts).
 * Assignment files: getAssignmentFileLinkAction in assignment-actions.ts.
 * Announcement files: getAnnouncementFileLinkAction in announcement-actions.ts.
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockFaculty, mockResources } from '@eduverse/api/src/mock-data';
import { getViewer, visibleToStudent, type Viewer } from './server-viewer';
import { r2FileLink } from './file-token';
import type { Auth } from './assessments-actions';

type Result<T> = { success: true; data: T } | { success: false; error: string };
const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const NOT_FOUND = 'File not found, or you do not have access to it.';

interface ResourceFile {
  fileKey?: string; fileName?: string; uploadedBy?: string;
  departmentId?: string; academicYear?: number; sections?: string[];
}

async function loadResource(id: string): Promise<ResourceFile | null> {
  if (!id) return null;
  if (isSupabaseConfigured()) {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
    const { data } = await createAdminClient()
      .from('resources')
      .select('file_key, file_name, uploaded_by, department_id, academic_year, sections')
      .eq('id', id)
      .maybeSingle();
    return data ? {
      fileKey: data.file_key || undefined, fileName: data.file_name || undefined, uploadedBy: data.uploaded_by || undefined,
      departmentId: data.department_id || undefined, academicYear: data.academic_year ?? undefined,
      sections: Array.isArray(data.sections) ? data.sections : [],
    } : null;
  }
  return mockResources.find(r => r.id === id) || null;
}

/** Same rule as the resource list: students see what targets them; staff see their own uploads, their HOD and admins see all of the department. */
function canSeeResource(v: Viewer, r: ResourceFile): boolean {
  if (v.role === 'student') return visibleToStudent(r, v);
  if (v.role === 'admin') return true;
  const mine = new Set([v.id]);
  const f = mockFaculty.find(m => m.userId === v.id || m.id === v.id);
  if (f) { mine.add(f.id); mine.add(f.userId); }
  if (r.uploadedBy && mine.has(r.uploadedBy)) return true;
  return v.role === 'hod' && (!r.departmentId || r.departmentId === v.departmentId);
}

export async function getResourceFileLinkAction(
  auth: Auth,
  resourceId: string,
  opts: { download?: boolean } = {},
): Promise<Result<{ url: string }>> {
  const v = await getViewer(auth?.token, auth?.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const r = await loadResource(String(resourceId || ''));
  if (!r || !r.fileKey || !canSeeResource(v, r)) return { success: false, error: NOT_FOUND };
  return { success: true, data: { url: r2FileLink(r.fileKey, v.id, opts.download ? 'download' : 'inline', r.fileName) } };
}
