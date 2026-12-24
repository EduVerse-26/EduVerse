import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@eduverse/api';
import { uploadToR2, deleteFromR2, isR2Configured } from '@/lib/r2';
import { mockResources } from '@eduverse/api/src/mock-data';
import type { LearningResource, ResourceType } from '@eduverse/types';
import { notifyTargetStudents, removeNotifications } from '@/lib/notification-store';
import { getViewer } from '@/lib/server-viewer';

function notifyResource(r: LearningResource) {
  return notifyTargetStudents(r, {
    key: `resource:${r.id}`, title: 'New study material', message: [r.title, r.courseCode].filter(Boolean).join(' • '), category: 'resource', link: '/student/resources',
  });
}

/**
 * The `resources` table is closed to the browser (no row security policies), so every read and
 * write goes through this route with the service role key. There is no fallback to the anon key:
 * when Supabase is configured without SUPABASE_SERVICE_ROLE_KEY the route refuses to work.
 */
const SERVICE_KEY_MISSING =
  'Server is missing SUPABASE_SERVICE_ROLE_KEY. Add it to .env.local (project root) and restart the server.';

function supabaseUrlConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return !!url && !url.includes('placeholder') && !url.includes('your-project-ref');
}

/** Returns a 500 response when Supabase is configured but the service role key is not. */
function serviceKeyMissing() {
  return supabaseUrlConfigured() && !process.env.SUPABASE_SERVICE_ROLE_KEY
    ? NextResponse.json({ success: false, error: SERVICE_KEY_MISSING }, { status: 500 })
    : null;
}

/** Service-role client, or null in local development (no Supabase). */
function getSupabaseServerClient(): SupabaseClient | null {
  if (!supabaseUrlConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  return createAdminClient() as SupabaseClient;
}

function mapSupabaseRowToResource(row: any): LearningResource {
  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    courseId: row.course_id || '',
    courseName: row.course_name || '',
    courseCode: row.course_code || '',
    type: (row.type || 'document') as ResourceType,
    fileUrl: row.file_url || '',
    fileName: row.file_name || '',
    fileSize: row.file_size ? Number(row.file_size) : undefined,
    fileKey: row.file_key || '',
    storageProvider: (row.storage_provider as any) || 'cloudflare-r2',
    uploadedBy: row.uploaded_by || '',
    academicYear: row.academic_year ?? undefined,
    sections: Array.isArray(row.sections) ? row.sections : [],
    departmentId: row.department_id || undefined,
    uploadedByName: row.uploaded_by_name || 'Faculty Member',
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

interface Viewer {
  id: string;
  role: string;
  departmentId?: string;
  academicYear?: number;
  section?: string;
}

/**
 * Identifies the caller from the `Authorization: Bearer <access token>` header (Supabase mode).
 * Uses the shared, briefly cached identity lookup, so repeat requests skip two database round trips.
 */
async function resolveViewer(req: NextRequest, _supabase: SupabaseClient): Promise<Viewer | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  return getViewer(token);
}

/** Whether a resource targets this student (year, section, department). Untargeted fields match everyone. */
function visibleToStudent(r: LearningResource, v: Viewer) {
  if (r.departmentId && v.departmentId && r.departmentId !== v.departmentId) return false;
  if (r.academicYear && r.academicYear !== v.academicYear) return false;
  if (r.sections?.length && (!v.section || !r.sections.map(s => s.toUpperCase()).includes(v.section))) return false;
  return true;
}

function applyFilters(list: LearningResource[], p: URLSearchParams) {
  const courseId = p.get('courseId');
  const type = p.get('type');
  const search = p.get('search')?.toLowerCase();
  const year = Number(p.get('academicYear')) || 0;
  const section = p.get('section')?.toUpperCase();
  return list.filter(r =>
    (!courseId || courseId === 'all' || r.courseId === courseId) &&
    (!type || type === 'all' || r.type === type) &&
    (!year || r.academicYear === year) &&
    (!section || section === 'ALL' || !r.sections?.length || r.sections.includes(section)) &&
    (!search ||
      r.title.toLowerCase().includes(search) ||
      (r.description || '').toLowerCase().includes(search) ||
      (r.fileName || '').toLowerCase().includes(search))
  );
}

// GET: List learning resources.
// Students only receive resources targeted at their own year / section / department.
export async function GET(req: NextRequest) {
  const keyMissing = serviceKeyMissing();
  if (keyMissing) return keyMissing;
  const { searchParams } = new URL(req.url);
  const supabase = getSupabaseServerClient();

  if (supabase) {
    const viewer = await resolveViewer(req, supabase);
    if (!viewer) {
      return NextResponse.json({ success: false, error: 'Please log in to view resources.' }, { status: 401 });
    }

    try {
      const { data, error } = await supabase.from('resources').select('*').order('created_at', { ascending: false });
      if (!error && data) {
        let results = data.map(mapSupabaseRowToResource);
        if (viewer.role === 'student') {
          results = results.filter(r => visibleToStudent(r, viewer));
        } else if (viewer.role !== 'admin') {
          // Faculty / HOD: only the resources they uploaded themselves
          results = results.filter(r => r.uploadedBy === viewer.id);
        }
        results = applyFilters(results, viewer.role === 'student' ? withoutAudienceParams(searchParams) : searchParams);
        return NextResponse.json({
          success: true,
          data: results,
          source: 'supabase',
          viewer: viewer.role === 'student' ? { academicYear: viewer.academicYear, section: viewer.section } : undefined,
        });
      }
      console.warn('Supabase resources table query error or not initialized yet:', error?.message);
    } catch (err: any) {
      console.warn('Supabase query error, falling back to local resources:', err?.message);
    }
  }

  // Local development fallback (no Supabase): filters come from query params
  return NextResponse.json({ success: true, data: applyFilters([...mockResources], searchParams), source: 'local' });
}

/** Students can't widen their audience via query params. */
function withoutAudienceParams(p: URLSearchParams) {
  const copy = new URLSearchParams(p);
  copy.delete('academicYear');
  copy.delete('section');
  return copy;
}

// POST: Upload file to Cloudflare R2 and save metadata to Supabase
export async function POST(req: NextRequest) {
  const keyMissing = serviceKeyMissing();
  if (keyMissing) return keyMissing;
  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const title = formData.get('title') as string;
    const description = (formData.get('description') as string) || '';
    const courseId = (formData.get('courseId') as string) || '';
    const courseName = (formData.get('courseName') as string) || '';
    const courseCode = (formData.get('courseCode') as string) || '';
    const type = (formData.get('type') as ResourceType) || 'document';
    let uploadedBy = (formData.get('uploadedBy') as string) || 'faculty-1';
    const uploadedByName = (formData.get('uploadedByName') as string) || 'Faculty Member';

    if (!title || !title.trim()) {
      return NextResponse.json({ success: false, error: 'Resource title is required.' }, { status: 400 });
    }

    // Audience: year (1-4) + sections (empty = all sections of that year)
    const academicYear = Number(formData.get('academicYear')) || 0;
    if (academicYear < 1 || academicYear > 4) {
      return NextResponse.json({ success: false, error: 'Select the year (1st–4th) this resource is for.' }, { status: 400 });
    }
    const sections = String(formData.get('sections') || '')
      .split(',')
      .map(s => s.trim().toUpperCase())
      .filter(s => s && s !== 'ALL');
    let departmentId = (formData.get('departmentId') as string) || '';

    // In Supabase mode, only signed-in staff can upload; department comes from their profile
    const authClient = getSupabaseServerClient();
    if (authClient) {
      const viewer = await resolveViewer(req, authClient);
      if (!viewer) return NextResponse.json({ success: false, error: 'Please log in again to upload.' }, { status: 401 });
      if (viewer.role === 'student') {
        return NextResponse.json({ success: false, error: 'Students cannot upload resources.' }, { status: 403 });
      }
      departmentId = viewer.departmentId || departmentId;
      uploadedBy = viewer.id; // owner comes from the verified login, never from the form
    }

    let fileUrl = '';
    let fileName = '';
    let fileSize = 0;
    let fileKey = '';
    let storageProvider: 'cloudflare-r2' | 'fallback' = 'fallback';

    if (file && file.size > 0) {
      fileName = file.name;
      fileSize = file.size;

      // Clean filename for R2 object key
      const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
      fileKey = `resources/${Date.now()}-${sanitizedName}`;

      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      // Upload to Cloudflare R2 (throws a descriptive error if R2 is configured but fails)
      let uploadResult: Awaited<ReturnType<typeof uploadToR2>>;
      try {
        uploadResult = await uploadToR2({
          key: fileKey,
          buffer,
          contentType: file.type || 'application/octet-stream',
        });
      } catch (err: any) {
        return NextResponse.json(
          { success: false, error: `File was not saved to Cloudflare R2. ${err.message}` },
          { status: 502 }
        );
      }

      fileUrl = uploadResult.publicUrl;
      storageProvider = uploadResult.provider;
    }

    const now = new Date().toISOString();
    const resourceId = `res-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    const newResource: LearningResource = {
      id: resourceId,
      title: title.trim(),
      description: description.trim(),
      courseId,
      courseName,
      courseCode,
      type,
      fileUrl,
      fileName,
      fileSize,
      fileKey,
      storageProvider: storageProvider === 'cloudflare-r2' ? 'cloudflare-r2' : 'local',
      academicYear,
      sections,
      departmentId: departmentId || undefined,
      uploadedBy,
      uploadedByName,
      createdAt: now,
      updatedAt: now,
    };

    // Save to Supabase resources table
    const supabase = getSupabaseServerClient();
    if (supabase) {
      try {
        const { data: dbData, error: dbError } = await supabase
          .from('resources')
          .insert({
            title: newResource.title,
            description: newResource.description,
            course_id: newResource.courseId,
            course_name: newResource.courseName,
            course_code: newResource.courseCode,
            type: newResource.type,
            file_url: newResource.fileUrl,
            file_name: newResource.fileName,
            file_size: newResource.fileSize,
            file_key: newResource.fileKey,
            storage_provider: newResource.storageProvider,
            uploaded_by: newResource.uploadedBy,
            uploaded_by_name: newResource.uploadedByName,
            academic_year: newResource.academicYear,
            sections: newResource.sections,
            department_id: newResource.departmentId || null,
            created_at: now,
            updated_at: now,
          })
          .select()
          .single();

        if (!dbError && dbData) {
          const createdResource = mapSupabaseRowToResource(dbData);
          // Also sync to mock array
          mockResources.unshift(createdResource);
          await notifyResource(createdResource);
          return NextResponse.json({
            success: true,
            data: createdResource,
            storage: storageProvider,
            database: 'supabase',
          });
        }
        // DB save failed: remove the orphaned file and report the real error
        console.error('Supabase insert failed:', dbError?.message);
        if (fileKey) await deleteFromR2(fileKey);
        const missingAudienceCols = /academic_year|sections|department_id/i.test(dbError?.message || '');
        return NextResponse.json(
          {
            success: false,
            error: missingAudienceCols
              ? 'Database needs updating for year/section sharing: run packages/api/src/migrations/add_resource_audience.sql in the Supabase SQL editor.'
              : `Resource details were not saved to the database: ${dbError?.message || 'unknown error'}`,
          },
          { status: 500 }
        );
      } catch (err: any) {
        console.error('Supabase insert error:', err?.message);
        if (fileKey) await deleteFromR2(fileKey);
        return NextResponse.json(
          { success: false, error: `Resource details were not saved to the database: ${err?.message || 'unknown error'}` },
          { status: 500 }
        );
      }
    }

    // Keep mock array updated
    mockResources.unshift(newResource);
    await notifyResource(newResource);

    return NextResponse.json({
      success: true,
      data: newResource,
      storage: storageProvider,
      database: 'local',
    });
  } catch (err: any) {
    console.error('Resource upload failed:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Internal server error while uploading resource' },
      { status: 500 }
    );
  }
}

// DELETE: Remove resource from Supabase and delete file from Cloudflare R2
export async function DELETE(req: NextRequest) {
  const keyMissing = serviceKeyMissing();
  if (keyMissing) return keyMissing;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const fileKey = searchParams.get('fileKey');

    if (!id) {
      return NextResponse.json({ success: false, error: 'Resource ID is required' }, { status: 400 });
    }

    const authClient = getSupabaseServerClient();
    if (authClient) {
      const viewer = await resolveViewer(req, authClient);
      if (!viewer) return NextResponse.json({ success: false, error: 'Please log in again.' }, { status: 401 });
      if (viewer.role === 'student') {
        return NextResponse.json({ success: false, error: 'Students cannot delete resources.' }, { status: 403 });
      }
      // Only the uploader (or their HOD / an admin) may delete it; the file key comes from the database
      const { data: row } = await authClient.from('resources').select('uploaded_by, department_id, file_key').eq('id', id).maybeSingle();
      if (!row) return NextResponse.json({ success: false, error: 'Resource not found.' }, { status: 404 });
      const allowed = row.uploaded_by === viewer.id || viewer.role === 'admin'
        || (viewer.role === 'hod' && (!row.department_id || row.department_id === viewer.departmentId));
      if (!allowed) return NextResponse.json({ success: false, error: 'You can only delete resources you uploaded.' }, { status: 403 });
      if (row.file_key) await deleteFromR2(row.file_key);
    } else if (fileKey) {
      // Local development (no Supabase)
      await deleteFromR2(fileKey);
    }

    // 2. Delete from Supabase
    const supabase = getSupabaseServerClient();
    if (supabase) {
      try {
        await supabase.from('resources').delete().eq('id', id);
      } catch (err) {
        console.warn('Supabase delete error:', err);
      }
    }

    await removeNotifications(`resource:${id}`);

    // 3. Remove from mock array
    const idx = mockResources.findIndex((r) => r.id === id);
    if (idx !== -1) {
      mockResources.splice(idx, 1);
    }

    return NextResponse.json({ success: true, message: 'Resource deleted successfully' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
