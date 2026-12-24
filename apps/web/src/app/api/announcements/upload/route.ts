import { NextRequest, NextResponse } from 'next/server';
import { getViewer } from '@/lib/server-viewer';
import { canPostAnnouncements } from '@/lib/announcement-rules';
import {
  ATTACHMENT_TYPES, IMAGE_TYPES, MAX_ATTACHMENT_BYTES, MAX_IMAGE_BYTES, extensionOf, saveAnnouncementFile,
} from '@/lib/announcement-storage';
import { announcementFileLink, EMBED_LINK_TTL_MS } from '@/lib/file-token';

/**
 * POST /api/announcements/upload (multipart: file, kind=image|attachment)
 * Only roles that can post announcements may upload. Requires `Authorization: Bearer <token>`.
 */
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  let localHint;
  try { localHint = JSON.parse(req.headers.get('x-local-user') || 'null') || undefined; } catch { localHint = undefined; }

  const viewer = await getViewer(token, localHint);
  if (!viewer) return NextResponse.json({ success: false, error: 'Please log in again.' }, { status: 401 });
  if (!canPostAnnouncements(viewer.role)) {
    return NextResponse.json({ success: false, error: 'You are not allowed to upload announcement files.' }, { status: 403 });
  }

  const form = await req.formData();
  const file = form.get('file') as File | null;
  const isImage = form.get('kind') === 'image';
  if (!file || file.size === 0) return NextResponse.json({ success: false, error: 'No file selected.' }, { status: 400 });

  const ext = extensionOf(file.name);
  const allowed = isImage ? IMAGE_TYPES : ATTACHMENT_TYPES;
  if (!allowed[ext]) {
    return NextResponse.json({
      success: false,
      error: isImage ? 'Images must be PNG, JPG, GIF or WebP.' : 'That file type is not allowed. Use PDF, Word, PowerPoint, Excel, TXT, CSV, ZIP or an image.',
    }, { status: 400 });
  }
  const limit = isImage ? MAX_IMAGE_BYTES : MAX_ATTACHMENT_BYTES;
  if (file.size > limit) {
    return NextResponse.json({ success: false, error: `File is larger than ${limit / (1024 * 1024)} MB.` }, { status: 400 });
  }

  try {
    const key = await saveAnnouncementFile(viewer.id, ext, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({
      success: true,
      data: { key, name: file.name.slice(0, 200), size: file.size, url: announcementFileLink(key, viewer.id, { ttlMs: EMBED_LINK_TTL_MS }) },
    });
  } catch (err: any) {
    console.error('[announcements] Upload failed:', err);
    return NextResponse.json({ success: false, error: `The file was not saved. ${err?.message || ''}`.trim() }, { status: 502 });
  }
}
