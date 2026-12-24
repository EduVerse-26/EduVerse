'use server';

/**
 * Announcement server actions. The sender's identity, role and department always come from
 * their verified login (see getViewer), never from what the browser sends.
 * Table: packages/api/src/migrations/create_announcements_table.sql
 */

import { createAdminClient, isSupabaseConfigured } from '@eduverse/api';
import { mockAnnouncements, mockDepartments } from '@eduverse/api/src/mock-data';
import { getViewer } from './server-viewer';
import type { Auth } from './assessments-actions';
import { notifyUsers, removeNotifications, usersWithRoles } from './notification-store';
import { announcementPlainText, embeddedImageKeys, sanitizeAnnouncementHtml, withSignedImageLinks } from './announcement-html';
import { announcementFileLink, EMBED_LINK_TTL_MS } from './file-token';
import type { Viewer } from './server-viewer';
import { ATTACHMENT_TYPES, extensionOf, isValidKey, removeAnnouncementFiles } from './announcement-storage';
import {
  allowedRecipients, canChooseDepartment, canPostAnnouncements, isRecipient, resolveAudience,
  RECIPIENT_LABELS, type AnnouncementAttachment, type PostedAnnouncement, type RecipientRole, type RecipientType,
} from './announcement-rules';

type Result<T> = { success: true; data: T } | { success: false; error: string };

const NOT_SIGNED_IN = 'Your session has expired. Please log in again.';
const MIGRATION_HINT = 'The announcements table is missing or outdated. Run packages/api/src/migrations/RUN_ALL_assessments.sql in the Supabase SQL editor.';

function db() { return isSupabaseConfigured() ? createAdminClient() : null; }
const dbError = (e: { code?: string; message?: string }) =>
  ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e.code || '') || /does not exist|could not find the/i.test(e.message || '')
    ? MIGRATION_HINT
    : e.message || 'Database error';

/** Files an announcement owns, so they can be cleaned up when it changes or is deleted. */
function ownedFileKeys(html: string, attachments: AnnouncementAttachment[], senderId: string) {
  return [...new Set([...embeddedImageKeys(html), ...attachments.map(a => a.key)])].filter(k => k.startsWith(`${senderId}/`));
}

/** Tells every recipient once. Editing only reaches people who were newly added. */
async function notifyRecipients(a: PostedAnnouncement) {
  const recipients = (await usersWithRoles(a.recipientRoles, a.departmentId)).filter(u => u.id !== a.senderId);
  await notifyUsers(recipients, {
    key: `announcement:${a.id}`, title: a.title, message: a.contentText.slice(0, 160) || 'New announcement', category: 'announcement',
    link: (role) => `/${role}/announcements`,
  });
}

function rowToAnnouncement(r: any): PostedAnnouncement {
  const content = sanitizeAnnouncementHtml(r.content || '');
  return {
    id: r.id, title: r.title, content, contentText: announcementPlainText(content),
    attachments: Array.isArray(r.attachments) ? r.attachments : [],
    priority: r.priority || 'normal',
    senderId: r.sender_id, authorName: r.sender_name || 'Staff', authorRole: r.sender_role,
    recipientType: r.recipient_type as RecipientType, recipientRoles: r.recipient_roles || [],
    departmentId: r.department_id || null, departmentName: r.department_name || null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

// Local development only (no Supabase): sample announcements mapped onto the role-based model
const localStore: PostedAnnouncement[] = mockAnnouncements.map(a => {
  const isInstitution = a.scope === 'institution';
  const recipientRoles: RecipientRole[] = isInstitution ? ['hod', 'faculty', 'student'] : a.authorRole === 'faculty' ? ['student'] : ['faculty', 'student'];
  const departmentId = isInstitution ? null : a.target.departmentId || null;
  return {
    id: a.id, title: a.title, content: sanitizeAnnouncementHtml(a.content), contentText: a.content, attachments: [],
    priority: a.priority, senderId: a.authorId, authorName: a.authorName,
    authorRole: a.authorRole, recipientType: a.authorRole === 'faculty' ? 'student' : 'all', recipientRoles, departmentId,
    departmentName: mockDepartments.find(d => d.id === departmentId)?.name || null, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
});

async function listDepartments(): Promise<{ id: string; name: string }[]> {
  const supabase = db();
  if (!supabase) return mockDepartments.map(d => ({ id: d.id, name: d.name }));
  const { data } = await supabase.from('departments').select('id, name').order('name');
  return data || [];
}

export interface AnnouncementFormOptions {
  recipients: { value: RecipientRole | 'all'; label: string }[];
  multiSelect: boolean;
  /** Admin: departments to choose from. */
  departments: { id: string; name: string }[];
  /** HOD: their department, shown fixed. */
  lockedDepartment: { id: string; name: string } | null;
  showDepartment: boolean;
}

/** The form's choices, decided on the server from the user's real role. */
export async function getAnnouncementFormAction(auth: Auth): Promise<Result<AnnouncementFormOptions>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  if (!canPostAnnouncements(v.role)) return { success: false, error: 'You are not allowed to post announcements.' };

  const allowed = allowedRecipients(v.role);
  const recipients: AnnouncementFormOptions['recipients'] = [
    ...allowed.map(value => ({ value, label: RECIPIENT_LABELS[value] })),
    ...(allowed.length > 1 ? [{ value: 'all' as const, label: RECIPIENT_LABELS.all }] : []),
  ];
  const departments = await listDepartments();
  const chooses = canChooseDepartment(v.role);
  return {
    success: true,
    data: {
      recipients,
      multiSelect: v.role === 'admin',
      departments: chooses ? departments : [],
      lockedDepartment: v.role === 'hod' ? departments.find(d => d.id === v.departmentId) || null : null,
      showDepartment: chooses || v.role === 'hod',
    },
  };
}

/** Embedded images get signed links for this viewer, who is allowed to read the announcement. */
function forViewer(a: PostedAnnouncement, v: Viewer): PostedAnnouncement {
  return { ...a, content: withSignedImageLinks(a.content, key => announcementFileLink(key, v.id, { ttlMs: EMBED_LINK_TTL_MS })) };
}

/** Announcements addressed to the signed-in user, and the ones they posted. */
export async function listAnnouncementsAction(auth: Auth): Promise<Result<{ received: PostedAnnouncement[]; sent: PostedAnnouncement[] }>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const byNewest = (a: PostedAnnouncement, b: PostedAnnouncement) => b.createdAt.localeCompare(a.createdAt);

  const supabase = db();
  if (!supabase) {
    return {
      success: true,
      data: {
        received: localStore.filter(a => isRecipient(a, v)).sort(byNewest).map(a => forViewer(a, v)),
        sent: localStore.filter(a => a.senderId === v.id).sort(byNewest).map(a => forViewer(a, v)),
      },
    };
  }

  // Filter in the query so other groups' announcements never leave the database
  let receivedQuery = supabase.from('announcements').select('*').contains('recipient_roles', [v.role]);
  receivedQuery = v.departmentId
    ? receivedQuery.or(`department_id.is.null,department_id.eq.${v.departmentId}`)
    : receivedQuery.is('department_id', null);

  const needsReceived = v.role !== 'admin';
  const [received, sent] = await Promise.all([
    needsReceived ? receivedQuery.order('created_at', { ascending: false }) : Promise.resolve({ data: [], error: null }),
    canPostAnnouncements(v.role)
      ? supabase.from('announcements').select('*').eq('sender_id', v.id).order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);
  const error = received.error || sent.error;
  if (error) return { success: false, error: dbError(error) };
  return {
    success: true,
    data: {
      received: (received.data || []).map(rowToAnnouncement).filter((a: PostedAnnouncement) => isRecipient(a, v)).map((a: PostedAnnouncement) => forViewer(a, v)),
      sent: (sent.data || []).map(rowToAnnouncement).map((a: PostedAnnouncement) => forViewer(a, v)),
    },
  };
}

export interface SaveAnnouncementInput {
  id?: string;
  title: string;
  content: string;
  urgent: boolean;
  recipients: string[];
  departmentId?: string | null;
  attachments?: AnnouncementAttachment[];
}

/** Creates an announcement, or updates one the signed-in user posted. */
export async function saveAnnouncementAction(auth: Auth, input: SaveAnnouncementInput): Promise<Result<PostedAnnouncement>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };

  const audience = resolveAudience({ role: v.role, departmentId: v.departmentId }, input);
  if (!audience.ok) return { success: false, error: audience.error };

  const title = (input.title || '').trim();
  if (title.length < 3 || title.length > 200) return { success: false, error: 'Title must be between 3 and 200 characters.' };

  if ((input.content || '').length > 500_000) return { success: false, error: 'The message is too long.' };
  const content = sanitizeAnnouncementHtml(input.content || '');
  const contentText = announcementPlainText(content);
  if (contentText.length > 20_000) return { success: false, error: 'Message must be at most 20,000 characters.' };

  // Attachments must be files this sender uploaded
  const rawAttachments = Array.isArray(input.attachments) ? input.attachments : [];
  if (rawAttachments.length > 10) return { success: false, error: 'You can attach at most 10 files.' };
  const validAttachment = (a: AnnouncementAttachment) =>
    typeof a?.key === 'string' && isValidKey(a.key) && a.key.startsWith(`${v.id}/`) && !!ATTACHMENT_TYPES[extensionOf(a.key)];
  if (!rawAttachments.every(validAttachment)) return { success: false, error: 'One of the attachments is not valid. Please attach it again.' };
  const attachments: AnnouncementAttachment[] = rawAttachments.map(a => ({
    key: a.key, name: String(a.name || 'file').slice(0, 200), size: Math.max(0, Number(a.size) || 0),
  }));

  if (!contentText && !embeddedImageKeys(content).length && !attachments.length) {
    return { success: false, error: 'Write a message or add an image or attachment.' };
  }

  let departmentName: string | null = null;
  if (audience.departmentId) {
    const dept = (await listDepartments()).find(d => d.id === audience.departmentId);
    if (!dept) return { success: false, error: 'That department does not exist.' };
    departmentName = dept.name;
  }

  const now = new Date().toISOString();
  const fields = {
    title, content, priority: input.urgent ? 'urgent' : 'normal',
    recipient_type: audience.recipientType, recipient_roles: audience.recipientRoles,
    department_id: audience.departmentId, department_name: departmentName, attachments, updated_at: now,
  };

  const supabase = db();
  if (supabase) {
    if (input.id) {
      const { data: before } = await supabase.from('announcements').select('content, attachments').eq('id', input.id).eq('sender_id', v.id).maybeSingle();
      // sender_id in the filter means only the author's own row can match
      const { data, error } = await supabase.from('announcements').update(fields).eq('id', input.id).eq('sender_id', v.id).select().maybeSingle();
      if (error) return { success: false, error: dbError(error) };
      if (!data) return { success: false, error: 'Announcement not found.' };
      if (before) {
        const keep = new Set(ownedFileKeys(content, attachments, v.id));
        await removeAnnouncementFiles(ownedFileKeys(before.content || '', before.attachments || [], v.id).filter(k => !keep.has(k)));
      }
      const updated = rowToAnnouncement(data);
      await notifyRecipients(updated);
      return { success: true, data: updated };
    }
    const { data, error } = await supabase.from('announcements')
      .insert({ ...fields, sender_id: v.id, sender_name: v.name, sender_role: v.role, created_at: now })
      .select().single();
    if (error) return { success: false, error: dbError(error) };
    const posted = rowToAnnouncement(data);
    await notifyRecipients(posted);
    return { success: true, data: posted };
  }

  const local: Omit<PostedAnnouncement, 'id' | 'senderId' | 'authorName' | 'authorRole' | 'createdAt'> = {
    title, content, contentText, attachments, priority: input.urgent ? 'urgent' : 'normal', recipientType: audience.recipientType,
    recipientRoles: audience.recipientRoles, departmentId: audience.departmentId, departmentName, updatedAt: now,
  };
  if (input.id) {
    const existing = localStore.find(a => a.id === input.id && a.senderId === v.id);
    if (!existing) return { success: false, error: 'Announcement not found.' };
    Object.assign(existing, local);
    await notifyRecipients(existing);
    return { success: true, data: existing };
  }
  const created: PostedAnnouncement = { ...local, id: `ann-${Date.now().toString(36)}`, senderId: v.id, authorName: v.name, authorRole: v.role, createdAt: now };
  localStore.unshift(created);
  await notifyRecipients(created);
  return { success: true, data: created };
}

/** Deletes an announcement the signed-in user posted. */
export async function deleteAnnouncementAction(auth: Auth, id: string): Promise<Result<null>> {
  const v = await getViewer(auth.token, auth.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };

  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase.from('announcements').delete().eq('id', id).eq('sender_id', v.id).select('content, attachments');
    if (error) return { success: false, error: dbError(error) };
    if (!data?.length) return { success: false, error: 'Announcement not found.' };
    await removeAnnouncementFiles(ownedFileKeys(data[0].content || '', data[0].attachments || [], v.id));
    await removeNotifications(`announcement:${id}`);
    return { success: true, data: null };
  }
  const idx = localStore.findIndex(a => a.id === id && a.senderId === v.id);
  if (idx === -1) return { success: false, error: 'Announcement not found.' };
  await removeAnnouncementFiles(ownedFileKeys(localStore[idx].content, localStore[idx].attachments, v.id));
  localStore.splice(idx, 1);
  await removeNotifications(`announcement:${id}`);
  return { success: true, data: null };
}

/**
 * A short-lived link to one attachment (or embedded image) of an announcement, for its sender
 * or one of its recipients only.
 */
export async function getAnnouncementFileLinkAction(auth: Auth, announcementId: string, key: string): Promise<Result<{ url: string }>> {
  const v = await getViewer(auth?.token, auth?.local);
  if (!v) return { success: false, error: NOT_SIGNED_IN };
  const notFound = { success: false as const, error: 'File not found, or you do not have access to it.' };
  if (!announcementId || !isValidKey(String(key || ''))) return notFound;

  let a: PostedAnnouncement | undefined;
  const supabase = db();
  if (supabase) {
    const { data } = await supabase.from('announcements').select('*').eq('id', announcementId).maybeSingle();
    a = data ? rowToAnnouncement(data) : undefined;
  } else {
    a = localStore.find(x => x.id === announcementId);
  }
  if (!a || (a.senderId !== v.id && !isRecipient(a, v))) return notFound;
  const file = a.attachments.find(f => f.key === key);
  if (!file && !embeddedImageKeys(a.content).includes(key)) return notFound;
  return { success: true, data: { url: announcementFileLink(key, v.id, { name: file?.name }) } };
}
