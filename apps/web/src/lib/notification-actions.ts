'use server';

/** Notification read/update actions. Every query is limited to the signed-in user's own rows. */

import { getViewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { localNotifications, notificationDb, rowToNotification, type AppNotification } from './notification-store';

type Result<T> = { success: true; data: T } | { success: false; error: string };

const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const MIGRATION_HINT = 'The notifications table is missing. Run packages/api/src/migrations/RUN_ALL_assessments.sql in the Supabase SQL editor.';
const LIMIT = 50;

const dbError = (e: { code?: string; message?: string }) =>
  ['42P01', 'PGRST205'].includes(e.code || '') || /does not exist|could not find the table/i.test(e.message || '') ? MIGRATION_HINT : e.message || 'Database error';

export async function listNotificationsAction(auth: Auth): Promise<Result<{ items: AppNotification[]; unread: number }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };

  const supabase = notificationDb();
  if (!supabase) {
    const mine = localNotifications.filter(n => n.userId === v.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { success: true, data: { items: mine.slice(0, LIMIT), unread: mine.filter(n => !n.readAt).length } };
  }

  const [list, count] = await Promise.all([
    supabase.from('notifications').select('*').eq('user_id', v.id).order('created_at', { ascending: false }).limit(LIMIT),
    supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', v.id).is('read_at', null),
  ]);
  const error = list.error || count.error;
  if (error) return { success: false, error: dbError(error) };
  return { success: true, data: { items: (list.data || []).map(rowToNotification), unread: count.count || 0 } };
}

export async function markNotificationReadAction(auth: Auth, id: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const now = new Date().toISOString();
  const supabase = notificationDb();
  if (!supabase) {
    const n = localNotifications.find(x => x.id === id && x.userId === v.id);
    if (n) n.readAt = now;
    return { success: true, data: null };
  }
  const { error } = await supabase.from('notifications').update({ read_at: now }).eq('id', id).eq('user_id', v.id);
  if (error) return { success: false, error: dbError(error) };
  return { success: true, data: null };
}

export async function markAllNotificationsReadAction(auth: Auth): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const now = new Date().toISOString();
  const supabase = notificationDb();
  if (!supabase) {
    localNotifications.filter(x => x.userId === v.id && !x.readAt).forEach(x => { x.readAt = now; });
    return { success: true, data: null };
  }
  const { error } = await supabase.from('notifications').update({ read_at: now }).eq('user_id', v.id).is('read_at', null);
  if (error) return { success: false, error: dbError(error) };
  return { success: true, data: null };
}
