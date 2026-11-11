import { NextRequest, NextResponse } from 'next/server';
import { uploadToR2 } from '@/lib/r2';
import { getViewer } from '@/lib/server-viewer';

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB

/**
 * POST /api/assignments/upload  (multipart: file)
 * Uploads an assignment file (student submission or faculty reference file) to Cloudflare R2
 * under assignments/<userId>/..., and returns its key. Requires `Authorization: Bearer <token>`.
 * In local development without Supabase, the `x-local-user` header ({id, role}) identifies the user.
 */
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  let localHint;
  try { localHint = JSON.parse(req.headers.get('x-local-user') || 'null') || undefined; } catch { localHint = undefined; }

  const viewer = await getViewer(token, localHint);
  if (!viewer) return NextResponse.json({ success: false, error: 'Please log in again.' }, { status: 401 });

  const form = await req.formData();
  const file = form.get('file') as File | null;
  if (!file || file.size === 0) return NextResponse.json({ success: false, error: 'No file selected' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ success: false, error: 'File is larger than 25 MB' }, { status: 400 });

  const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
  const key = `assignments/${viewer.id}/${Date.now()}-${safeName}`;

  try {
    await uploadToR2({ key, buffer: Buffer.from(await file.arrayBuffer()), contentType: file.type || 'application/octet-stream' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: `File was not saved. ${err.message}` }, { status: 502 });
  }

  return NextResponse.json({ success: true, data: { key, name: file.name, size: file.size } });
}
