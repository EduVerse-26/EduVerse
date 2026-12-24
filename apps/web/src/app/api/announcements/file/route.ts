import { NextRequest, NextResponse } from 'next/server';
import { ATTACHMENT_TYPES, IMAGE_TYPES, extensionOf, isValidKey, readAnnouncementFile } from '@/lib/announcement-storage';
import { verifyFileToken, LINK_EXPIRED } from '@/lib/file-token';

/**
 * GET /api/announcements/file?key=...&name=...&t=<signed link token>
 * The token is issued only to the sender and recipients of the announcement (see announcement-actions).
 * Images and PDFs open in the browser; everything else downloads.
 * The type comes from the stored extension, never from what the uploader claimed.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const key = searchParams.get('key') || '';
  if (!isValidKey(key)) return NextResponse.json({ error: 'File not found' }, { status: 404 });
  if (!verifyFileToken(searchParams.get('t'), 'announcement', key)) return NextResponse.json({ error: LINK_EXPIRED }, { status: 403 });

  const ext = extensionOf(key);
  const contentType = ATTACHMENT_TYPES[ext];
  if (!contentType) return NextResponse.json({ error: 'File not found' }, { status: 404 });

  const buffer = await readAnnouncementFile(key);
  if (!buffer) return NextResponse.json({ error: 'File not found' }, { status: 404 });

  const inline = !!IMAGE_TYPES[ext] || ext === 'pdf';
  const name = (searchParams.get('name') || key.split('/').pop() || 'file').replace(/[\r\n"]/g, '');
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
    },
  });
}
