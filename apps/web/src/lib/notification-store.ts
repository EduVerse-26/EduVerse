/**
 * Creates and removes notifications. Server-only (not server actions, so browsers can't call it).
 * Failures are logged and swallowed: a notification problem must never block the action that caused it.
 */
import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockUsers } from '@eduverse/api/src/mock-data';
import { getTargetRoster } from './exam-grant-store';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  category: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotifyInput {
  /** Subject of the notification, e.g. `quiz:<id>`. A user has at most one per key. */
  key: string;
  title: string;
  message: string;
  category: string;
  link: string | ((role: string | undefined) => string);
  /** true: refresh the existing one and mark it unread (chat, re-grade). false: leave it alone. */
  replace?: boolean;
}

interface Recipient { id: string; role?: string }

// Local development only (no Supabase)
export const localNotifications: (AppNotification & { userId: string; key: string })[] = [];

export function notificationDb() { return isSupabaseConfigured() ? createAdminClient() : null; }

export function rowToNotification(r: any): AppNotification {
  return { id: r.id, title: r.title, message: r.message || '', category: r.category || 'general', link: r.link || null, readAt: r.read_at || null, createdAt: r.created_at };
}

const CHUNK = 500;

export async function notifyUsers(recipients: Recipient[], n: NotifyInput): Promise<void> {
  const unique = [...new Map(recipients.map(r => [r.id, r])).values()];
  if (!unique.length) return;
  const now = new Date().toISOString();
  const linkFor = (r: Recipient) => (typeof n.link === 'function' ? n.link(r.role) : n.link);

  try {
    const supabase = notificationDb();
    if (!supabase) {
      for (const r of unique) {
        const existing = localNotifications.find(x => x.userId === r.id && x.key === n.key);
        if (existing && !n.replace) continue;
        if (existing) Object.assign(existing, { title: n.title, message: n.message, link: linkFor(r), readAt: null, createdAt: now });
        else localNotifications.push({ id: `ntf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, userId: r.id, key: n.key, title: n.title, message: n.message, category: n.category, link: linkFor(r), readAt: null, createdAt: now });
      }
      return;
    }
    const rows = unique.map(r => ({
      user_id: r.id, dedupe_key: n.key, title: n.title, message: n.message, category: n.category, link: linkFor(r), read_at: null, created_at: now,
    }));
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await supabase.from('notifications').upsert(rows.slice(i, i + CHUNK), { onConflict: 'user_id,dedupe_key', ignoreDuplicates: !n.replace });
      if (error) { console.error('[notifications] Could not save:', error.message); return; }
    }
  } catch (err) {
    console.error('[notifications] Could not save:', err);
  }
}

/** Notifies the students a quiz / exam / assignment / resource is targeted at. */
export async function notifyTargetStudents(item: { academicYear?: number; sections?: string[]; departmentId?: string }, n: NotifyInput) {
  try {
    await notifyUsers((await getTargetRoster(item)).map(s => ({ id: s.id, role: 'student' })), n);
  } catch (err) {
    console.error('[notifications] Could not load recipients:', err);
  }
}

/** Users holding any of these roles, limited to one department when given. */
export async function usersWithRoles(roles: string[], departmentId: string | null): Promise<Recipient[]> {
  const supabase = notificationDb();
  if (!supabase) {
    return mockUsers.filter(u => roles.includes(u.role) && (!departmentId || u.departmentId === departmentId)).map(u => ({ id: u.id, role: u.role }));
  }
  let q = supabase.from('profiles').select('id, role').in('role', roles);
  if (departmentId) q = q.eq('department_id', departmentId);
  const { data, error } = await q;
  if (error) { console.error('[notifications] Could not load recipients:', error.message); return []; }
  return (data || []).map((r: any) => ({ id: r.id, role: r.role }));
}

/** Removes a notification for everyone, when what it pointed to is gone. */
export async function removeNotifications(key: string) {
  try {
    const supabase = notificationDb();
    if (!supabase) {
      for (let i = localNotifications.length - 1; i >= 0; i--) if (localNotifications[i].key === key) localNotifications.splice(i, 1);
      return;
    }
    const { error } = await supabase.from('notifications').delete().eq('dedupe_key', key);
    if (error) console.error('[notifications] Could not remove:', error.message);
  } catch (err) {
    console.error('[notifications] Could not remove:', err);
  }
}

/** Marks one subject read for one user (e.g. they opened the chat it was about). */
export async function markNotificationKeyRead(userId: string, key: string) {
  try {
    const now = new Date().toISOString();
    const supabase = notificationDb();
    if (!supabase) {
      localNotifications.filter(x => x.userId === userId && x.key === key).forEach(x => { x.readAt = now; });
      return;
    }
    await supabase.from('notifications').update({ read_at: now }).eq('user_id', userId).eq('dedupe_key', key).is('read_at', null);
  } catch (err) {
    console.error('[notifications] Could not update:', err);
  }
}
