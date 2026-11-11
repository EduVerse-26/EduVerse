/**
 * Storage for announcement images and attachments: a private Supabase Storage bucket
 * (in-memory when Supabase is not configured). Server-only.
 */
import { randomUUID } from 'crypto';
import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';

const BUCKET = 'announcements';

export const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
};
/** HTML, SVG and scripts are deliberately excluded: they could run in the viewer's browser. */
export const ATTACHMENT_TYPES: Record<string, string> = {
  ...IMAGE_TYPES,
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
};

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export const extensionOf = (name: string) => name.split('.').pop()?.toLowerCase() || '';

/** Keys look like <senderId>/<uuid>.<ext>; anything else is refused. */
export const isValidKey = (key: string) => /^[\w-]+\/[0-9a-f-]{36}\.[a-z0-9]+$/.test(key);

const memory = new Map<string, Buffer>();

function storage() {
  return isSupabaseConfigured() ? createAdminClient().storage : null;
}

export async function saveAnnouncementFile(senderId: string, ext: string, buffer: Buffer): Promise<string> {
  const key = `${senderId}/${randomUUID()}.${ext}`;
  const s = storage();
  if (!s) { memory.set(key, buffer); return key; }

  const options = { contentType: ATTACHMENT_TYPES[ext], upsert: false };
  let { error } = await s.from(BUCKET).upload(key, buffer, options);
  if (error && /bucket not found/i.test(error.message)) {
    const created = await s.createBucket(BUCKET, { public: false });
    if (created.error && !/already exists/i.test(created.error.message)) throw new Error(created.error.message);
    ({ error } = await s.from(BUCKET).upload(key, buffer, options));
  }
  if (error) throw new Error(error.message);
  return key;
}

export async function readAnnouncementFile(key: string): Promise<Buffer | null> {
  const s = storage();
  if (!s) return memory.get(key) || null;
  const { data, error } = await s.from(BUCKET).download(key);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

/** Best effort: a leftover file must never block saving or deleting an announcement. */
export async function removeAnnouncementFiles(keys: string[]) {
  if (!keys.length) return;
  const s = storage();
  if (!s) { keys.forEach(k => memory.delete(k)); return; }
  const { error } = await s.from(BUCKET).remove(keys);
  if (error) console.error('[announcements] Could not remove files:', error.message);
}
