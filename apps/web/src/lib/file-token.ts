/**
 * Short-lived signed links for stored files. Server-only (not a 'use server' file).
 *
 * A normal link (<a href>, <img src>, window.open) cannot send an Authorization header, so the
 * file routes accept a token in the URL instead. A token is issued only by server code that has
 * already checked the signed-in user may see the item, names exactly one file key, and expires.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export type FileScope = 'r2' | 'announcement';
export type Disposition = 'inline' | 'download';

interface Payload {
  s: FileScope;   // which storage the key lives in
  k: string;      // the storage key
  d: Disposition; // open in the browser or download
  e: number;      // expiry, ms since epoch
  u: string;      // viewer the link was issued to (for logs; not re-checked)
  n?: string;     // download file name
}

/** Links for a click: opened at once, so a few minutes is plenty. */
export const CLICK_LINK_TTL_MS = 5 * 60_000;
/** Images embedded in announcements stay valid while the page is open. */
export const EMBED_LINK_TTL_MS = 60 * 60_000;

function secret(): Buffer {
  const g = globalThis as any;
  if (g.__eduverseFileLinkSecret) return g.__eduverseFileLinkSecret;
  const configured = process.env.FILE_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  // Without a configured secret (local development) a random one is kept for the life of the
  // process, shared through globalThis by route handlers and server actions.
  g.__eduverseFileLinkSecret = configured
    ? createHmac('sha256', configured).update('eduverse-file-links-v1').digest()
    : randomBytes(32);
  return g.__eduverseFileLinkSecret;
}

const sign = (body: string) => createHmac('sha256', secret()).update(body).digest('base64url');

export function signFileToken(p: { scope: FileScope; key: string; disposition: Disposition; viewerId: string; filename?: string; ttlMs?: number }): string {
  const payload: Payload = { s: p.scope, k: p.key, d: p.disposition, e: Date.now() + (p.ttlMs ?? CLICK_LINK_TTL_MS), u: p.viewerId };
  if (p.filename) payload.n = p.filename.slice(0, 200);
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

/** The token's contents if it is genuine, unexpired, and for this scope and key; otherwise null. */
export function verifyFileToken(token: string | null | undefined, scope: FileScope, key: string): Payload | null {
  if (!token || typeof token !== 'string' || token.length > 4000) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Payload;
    if (p.s !== scope || p.k !== key || typeof p.e !== 'number' || p.e < Date.now()) return null;
    return p;
  } catch {
    return null;
  }
}

/** URL of a stored R2 file (resources and assignments). */
export function r2FileLink(key: string, viewerId: string, disposition: Disposition, filename?: string): string {
  const t = signFileToken({ scope: 'r2', key, disposition, viewerId, filename });
  const route = disposition === 'download' ? '/api/resources/download' : '/api/resources/file';
  return `${route}?key=${encodeURIComponent(key)}&t=${encodeURIComponent(t)}`;
}

/** URL of an announcement image or attachment. */
export function announcementFileLink(key: string, viewerId: string, opts: { name?: string; ttlMs?: number } = {}): string {
  const t = signFileToken({ scope: 'announcement', key, disposition: 'inline', viewerId, filename: opts.name, ttlMs: opts.ttlMs });
  return `/api/announcements/file?key=${encodeURIComponent(key)}${opts.name ? `&name=${encodeURIComponent(opts.name)}` : ''}&t=${encodeURIComponent(t)}`;
}

export const LINK_EXPIRED = 'This link has expired or is not valid. Go back and open the file again.';
