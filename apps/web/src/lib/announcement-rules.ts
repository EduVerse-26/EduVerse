/**
 * Who may post announcements to whom, and who may read them.
 * Pure logic (no I/O). The server actions enforce these rules; the form only mirrors them.
 */

export type RecipientRole = 'hod' | 'faculty' | 'student';
export type RecipientType = RecipientRole | 'all' | 'multiple';

export const RECIPIENT_LABELS: Record<RecipientRole | 'all', string> = {
  hod: 'HODs',
  faculty: 'Faculties',
  student: 'Students',
  all: 'All',
};

const ALLOWED: Record<string, RecipientRole[]> = {
  admin: ['hod', 'faculty', 'student'],
  hod: ['faculty', 'student'],
  faculty: ['student'],
};

export const allowedRecipients = (role: string): RecipientRole[] => ALLOWED[role] || [];
export const canPostAnnouncements = (role: string) => allowedRecipients(role).length > 0;
/** Only Admin may post to all departments or pick a department. */
export const canChooseDepartment = (role: string) => role === 'admin';

export interface AnnouncementAttachment {
  key: string;
  name: string;
  size: number;
}

export interface PostedAnnouncement {
  id: string;
  title: string;
  /** Sanitized HTML. */
  content: string;
  /** Plain-text version, for previews. */
  contentText: string;
  attachments: AnnouncementAttachment[];
  priority: 'low' | 'normal' | 'high' | 'urgent';
  senderId: string;
  authorName: string;
  authorRole: string;
  recipientType: RecipientType;
  recipientRoles: RecipientRole[];
  departmentId: string | null;
  departmentName: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ResolvedAudience =
  | { ok: true; recipientRoles: RecipientRole[]; recipientType: RecipientType; departmentId: string | null }
  | { ok: false; error: string };

/** Validates a requested audience against the sender's role. Unauthorized requests are rejected, not trimmed. */
export function resolveAudience(
  sender: { role: string; departmentId?: string | null },
  request: { recipients: string[]; departmentId?: string | null },
): ResolvedAudience {
  const allowed = allowedRecipients(sender.role);
  if (!allowed.length) return { ok: false, error: 'You are not allowed to post announcements.' };

  const requested = [...new Set(request.recipients || [])];
  if (!requested.length) return { ok: false, error: 'Select who should receive this announcement.' };

  const unauthorized = requested.filter(r => r !== 'all' && !allowed.includes(r as RecipientRole));
  if (unauthorized.length) return { ok: false, error: 'You are not allowed to send announcements to that group.' };

  const recipientRoles = requested.includes('all') ? [...allowed] : allowed.filter(r => requested.includes(r));
  const recipientType: RecipientType =
    allowed.length > 1 && recipientRoles.length === allowed.length ? 'all'
      : recipientRoles.length === 1 ? recipientRoles[0]
      : 'multiple';

  if (canChooseDepartment(sender.role)) {
    return { ok: true, recipientRoles, recipientType, departmentId: request.departmentId || null };
  }

  // HOD and Faculty are always limited to their own department
  if (!sender.departmentId) return { ok: false, error: 'Your account has no department, so you cannot post announcements.' };
  if (request.departmentId && request.departmentId !== sender.departmentId) {
    return { ok: false, error: 'You can only post announcements to your own department.' };
  }
  return { ok: true, recipientRoles, recipientType, departmentId: sender.departmentId };
}

/** An announcement reaches a user only if their role was targeted and their department matches. */
export function isRecipient(
  a: Pick<PostedAnnouncement, 'recipientRoles' | 'departmentId' | 'senderId'>,
  viewer: { id: string; role: string; departmentId?: string | null },
): boolean {
  if (a.senderId === viewer.id) return false;
  if (!a.recipientRoles.includes(viewer.role as RecipientRole)) return false;
  return !a.departmentId || a.departmentId === viewer.departmentId;
}

export function recipientSummary(a: Pick<PostedAnnouncement, 'recipientType' | 'recipientRoles' | 'departmentName'>): string {
  const who = a.recipientType === 'all' ? 'All' : a.recipientRoles.map(r => RECIPIENT_LABELS[r]).join(', ');
  return `${who} • ${a.departmentName || 'All departments'}`;
}
