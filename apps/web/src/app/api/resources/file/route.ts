import { NextRequest, NextResponse } from 'next/server';
import { getFileFromR2, getR2FileUrl } from '@/lib/r2';

function getMimeType(key: string, fallback: string = 'application/octet-stream'): string {
  if (fallback && fallback !== 'application/octet-stream') return fallback;
  const ext = key.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'pdf': return 'application/pdf';
    case 'png': return 'image/png';
    case 'jpg':
    case 'jpeg': return 'image/jpeg';
    case 'gif': return 'image/gif';
    case 'webp': return 'image/webp';
    case 'svg': return 'image/svg+xml';
    case 'mp4': return 'video/mp4';
    case 'webm': return 'video/webm';
    case 'mp3': return 'audio/mpeg';
    case 'txt': return 'text/plain; charset=utf-8';
    case 'html': return 'text/html; charset=utf-8';
    case 'json': return 'application/json';
    default: return fallback;
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const key = searchParams.get('key');

  if (!key) {
    return NextResponse.json({ error: 'File key is required' }, { status: 400 });
  }

  try {
    // Fast path: send the browser straight to Cloudflare instead of streaming the file through here
    const ext = key.split('.').pop()?.toLowerCase() || '';
    const typeFromName = getMimeType(key, '');
    const direct = await getR2FileUrl(key, { contentType: typeFromName || undefined }).catch(() => null);
    if (direct && ext !== 'html' && ext !== 'svg') return NextResponse.redirect(direct, 302);

    const file = await getFileFromR2(key);

    if (!file) {
      return NextResponse.json({ error: 'File not found in storage' }, { status: 404 });
    }

    const detectedType = getMimeType(key, file.contentType);

    const headers = new Headers();
    headers.set('Content-Type', detectedType);
    headers.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');

    // Extract filename from key if possible
    const filename = key.split('/').pop() || 'resource';
    headers.set('Content-Disposition', `inline; filename="${filename}"`);

    return new NextResponse(file.buffer as any, {
      status: 200,
      headers,
    });
  } catch (err: any) {
    console.error('Error fetching file from R2:', err);
    return NextResponse.json({ error: 'Failed to retrieve file from storage', ...(process.env.NODE_ENV !== 'production' ? { detail: String(err?.message || err) } : {}) }, { status: 500 });
  }
}
