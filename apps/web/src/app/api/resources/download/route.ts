import { NextRequest, NextResponse } from 'next/server';
import { getFileFromR2, getR2FileUrl } from '@/lib/r2';
import { verifyFileToken, LINK_EXPIRED } from '@/lib/file-token';

/** GET /api/resources/download?key=...&t=<signed link token>: downloads a resource or assignment file. */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const key = searchParams.get('key');

  if (!key) {
    return NextResponse.json({ error: 'File key is required' }, { status: 400 });
  }
  // Only a signed link issued after an access check downloads a file; knowing the key is not enough.
  const link = verifyFileToken(searchParams.get('t'), 'r2', key);
  if (!link) return NextResponse.json({ error: LINK_EXPIRED }, { status: 403 });
  const filename = (link.n || key.split('/').pop() || 'download').replace(/[\r\n"]/g, '');

  try {
    // Fast path: download straight from Cloudflare instead of streaming the file through here
    const direct = await getR2FileUrl(key, { download: true, filename }).catch(() => null);
    if (direct) return NextResponse.redirect(direct, 302);

    const file = await getFileFromR2(key);

    if (!file) {
      return NextResponse.json({ error: 'File not found in storage' }, { status: 404 });
    }

    const headers = new Headers();
    headers.set('Content-Type', file.contentType || 'application/octet-stream');
    headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);

    return new NextResponse(file.buffer as any, {
      status: 200,
      headers,
    });
  } catch (err: any) {
    console.error('Error downloading file from R2:', err);
    return NextResponse.json({ error: 'Failed to download file' }, { status: 500 });
  }
}
