import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

// In-memory fallback storage, used ONLY when R2 credentials are not set in .env.local.
// When R2 is configured, upload failures are reported instead of silently falling back,
// because in-memory files are lost on every server restart.
const fallbackStorage = new Map<string, { buffer: Buffer; contentType: string }>();

/** Reads an env var, stripping surrounding whitespace and quotes (common copy-paste mistakes). */
function env(name: string): string {
  return (process.env[name] || '').trim().replace(/^["']|["']$/g, '').trim();
}

function r2Config() {
  const accountId = env('R2_ACCOUNT_ID');
  return {
    accountId,
    accessKeyId: env('R2_ACCESS_KEY_ID'),
    secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
    bucket: env('R2_BUCKET_NAME') || 'eduverse-resources',
    endpoint: env('R2_ENDPOINT').replace(/\/$/, '') || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : ''),
    publicUrl: env('R2_PUBLIC_URL') || env('NEXT_PUBLIC_R2_PUBLIC_URL'),
  };
}

export function isR2Configured(): boolean {
  const c = r2Config();
  return Boolean(
    c.accountId && c.accessKeyId && c.secretAccessKey && env('R2_BUCKET_NAME') &&
    !c.accountId.includes('your_') && !c.accessKeyId.includes('your_') && !c.secretAccessKey.includes('your_')
  );
}

let _r2Client: S3Client | null = null;

export function getR2Client(): S3Client | null {
  if (!isR2Configured()) return null;
  if (!_r2Client) {
    const c = r2Config();
    _r2Client = new S3Client({
      region: 'auto',
      endpoint: c.endpoint,
      credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
      forcePathStyle: true,
    });
  }
  return _r2Client;
}

export function getR2BucketName(): string {
  return r2Config().bucket;
}

/** Turns an S3/R2/network error into a message that says what to fix. Never includes secrets. */
export function describeR2Error(err: any): string {
  const name: string = err?.name || err?.Code || '';
  const code: string = err?.code || err?.cause?.code || '';
  const msg: string = err?.message || String(err);
  const status: number | undefined = err?.$metadata?.httpStatusCode;
  const bucket = getR2BucketName();

  if (name === 'InvalidAccessKeyId' || (status === 403 && /access key/i.test(msg))) {
    return 'R2_ACCESS_KEY_ID is not valid. Create an R2 API token (Cloudflare → R2 → Manage R2 API Tokens) and copy its Access Key ID.';
  }
  if (name === 'SignatureDoesNotMatch') {
    return 'R2_SECRET_ACCESS_KEY does not match the access key. Re-copy the Secret Access Key for the same R2 API token.';
  }
  if (name === 'NoSuchBucket' || (status === 404 && !/key/i.test(name))) {
    return `Bucket "${bucket}" was not found in this Cloudflare account. Check R2_BUCKET_NAME (it is case-sensitive) and R2_ACCOUNT_ID.`;
  }
  if (name === 'AccessDenied' || status === 403) {
    return `Access denied to bucket "${bucket}". Give the R2 API token "Object Read & Write" permission and include this bucket.`;
  }
  if (name === 'Unauthorized' || status === 401) {
    return 'R2 rejected the credentials. Check R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY (use the S3 keys, not the Cloudflare API token value).';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return 'Could not resolve the R2 endpoint. Check R2_ACCOUNT_ID (32-character hex account ID) and your internet connection.';
  }
  if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'ECONNRESET' || name === 'TimeoutError') {
    return 'Could not connect to Cloudflare R2 (network timeout or blocked connection). Check firewall/proxy/antivirus settings.';
  }
  if (/handshake failure|alert number 40/i.test(msg)) {
    // Cloudflare refuses TLS for <id>.r2.cloudflarestorage.com when it doesn't know that account's R2 endpoint
    return 'Cloudflare does not recognize the R2 endpoint for this R2_ACCOUNT_ID. Copy the Account ID shown on the Cloudflare dashboard R2 Overview page (or use the full S3 API URL as R2_ENDPOINT), and make sure R2 is activated on that account.';
  }
  if (/EPROTO|SSL|TLS|certificate/i.test(msg + code)) {
    return 'TLS/SSL error connecting to R2. Check R2_ACCOUNT_ID, or whether a proxy/antivirus is intercepting HTTPS.';
  }
  return `R2 error${name ? ` (${name})` : ''}: ${msg}`;
}

/**
 * Uploads a file buffer to Cloudflare R2.
 * Throws a descriptive error if R2 is configured but the upload fails.
 * Uses in-memory fallback only when R2 is not configured at all.
 */
export async function uploadToR2(params: {
  key: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{ key: string; publicUrl: string; provider: 'cloudflare-r2' | 'fallback' }> {
  const { key, buffer, contentType } = params;

  if (!isR2Configured()) {
    console.warn('[R2 Storage] R2 credentials not configured. Storing in temporary in-memory cache (lost on restart).');
    fallbackStorage.set(key, { buffer, contentType });
    return { key, publicUrl: `/api/resources/file?key=${encodeURIComponent(key)}`, provider: 'fallback' };
  }

  const client = getR2Client()!;
  try {
    await client.send(new PutObjectCommand({ Bucket: getR2BucketName(), Key: key, Body: buffer, ContentType: contentType }));
  } catch (err) {
    const reason = describeR2Error(err);
    console.error('[R2 Storage] Upload failed:', reason, err);
    throw new Error(reason);
  }

  const { publicUrl } = r2Config();
  return {
    key,
    publicUrl: publicUrl ? `${publicUrl.replace(/\/$/, '')}/${key}` : `/api/resources/file?key=${encodeURIComponent(key)}`,
    provider: 'cloudflare-r2',
  };
}

/** Deletes a file from Cloudflare R2 bucket */
export async function deleteFromR2(key: string): Promise<boolean> {
  if (!isR2Configured()) {
    fallbackStorage.delete(key);
    return true;
  }
  try {
    await getR2Client()!.send(new DeleteObjectCommand({ Bucket: getR2BucketName(), Key: key }));
    return true;
  } catch (err) {
    console.error('[R2 Storage] Error deleting object from R2:', describeR2Error(err));
    return false;
  }
}

/**
 * A short-lived link the browser can open straight from Cloudflare, so files don't pass through
 * this server. Uses R2_PUBLIC_URL when set. Returns null when R2 isn't configured (in-memory files).
 */
export async function getR2FileUrl(key: string, opts: { download?: boolean; filename?: string; contentType?: string } = {}): Promise<string | null> {
  if (!isR2Configured()) return null;
  const { publicUrl } = r2Config();
  if (publicUrl && !opts.download) return `${publicUrl.replace(/\/$/, '')}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const filename = (opts.filename || key.split('/').pop() || 'file').replace(/["\r\n]/g, '');
  return getSignedUrl(
    getR2Client()!,
    new GetObjectCommand({
      Bucket: getR2BucketName(),
      Key: key,
      ResponseContentDisposition: `${opts.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(filename)}`,
      ...(opts.contentType ? { ResponseContentType: opts.contentType } : {}),
    }),
    { expiresIn: 10 * 60 },
  );
}

/** Retrieves a file from Cloudflare R2 bucket (or the in-memory cache for files uploaded without R2) */
export async function getFileFromR2(key: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isR2Configured()) return fallbackStorage.get(key) || null;

  try {
    const response = await getR2Client()!.send(new GetObjectCommand({ Bucket: getR2BucketName(), Key: key }));
    if (!response.Body) return null;
    const bytes = await response.Body.transformToByteArray();
    return { buffer: Buffer.from(bytes), contentType: response.ContentType || 'application/octet-stream' };
  } catch (err) {
    console.error('[R2 Storage] Error reading object from R2:', describeR2Error(err));
    return fallbackStorage.get(key) || null;
  }
}

/** Connectivity check used by /api/resources/health. Returns no secrets. */
export async function checkR2Health(): Promise<{
  configured: boolean;
  ok: boolean;
  bucket: string;
  endpointHost: string;
  publicUrlSet: boolean;
  missing: string[];
  error?: string;
  detail?: string;
}> {
  const c = r2Config();
  const missing = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].filter(
    n => !env(n) || env(n).includes('your_')
  );
  let endpointHost = '';
  try { endpointHost = c.endpoint ? new URL(c.endpoint).host.replace(/^[^.]{6}/, '******') : ''; } catch { endpointHost = 'invalid URL'; }
  const base = { configured: isR2Configured(), bucket: c.bucket, endpointHost, publicUrlSet: !!c.publicUrl, missing };

  if (!base.configured) return { ...base, ok: false, error: `Missing R2 settings: ${missing.join(', ')}` };
  if (c.accountId && !/^[0-9a-f]{32}$/i.test(c.accountId) && !env('R2_ENDPOINT')) {
    return { ...base, ok: false, error: 'R2_ACCOUNT_ID should be the 32-character hex Account ID from the Cloudflare dashboard sidebar.' };
  }
  try {
    await getR2Client()!.send(new ListObjectsV2Command({ Bucket: c.bucket, MaxKeys: 1 }));
    return { ...base, ok: true };
  } catch (err) {
    const e = err as any;
    const detail = [e?.name, e?.code || e?.cause?.code, e?.$metadata?.httpStatusCode, String(e?.message || '').slice(0, 300)]
      .filter(Boolean).join(' | ');
    return { ...base, ok: false, error: describeR2Error(err), detail };
  }
}
