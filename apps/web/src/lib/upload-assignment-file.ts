'use client';

import type { Auth } from './assessments-actions';

/** Uploads an assignment file through /api/assignments/upload and returns its storage key. */
export async function uploadAssignmentFile(auth: Auth, file: File): Promise<{ key: string; name: string; size: number }> {
  const form = new FormData();
  form.append('file', file);
  const headers: Record<string, string> = {};
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
  if (auth.local) headers['x-local-user'] = JSON.stringify(auth.local);
  const res = await fetch('/api/assignments/upload', { method: 'POST', body: form, headers });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new Error(json?.error || `Upload failed (${res.status})`);
  return json.data;
}
