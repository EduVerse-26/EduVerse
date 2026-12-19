import { NextRequest, NextResponse } from 'next/server';
import { getFileFromR2, getR2FileUrl } from '@/lib/r2';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const key = searchParams.get('key');
  const filename = searchParams.get('filename') || key?.split('/').pop() || 'download';

  if (!key) {
    return NextResponse.json({ error: 'File key is required' }, { status: 400 });
  }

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
