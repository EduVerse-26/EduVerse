'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Loader2, Megaphone, Paperclip, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { getAnnouncementFormAction, saveAnnouncementAction } from '@/lib/announcement-actions';
import { canPostAnnouncements, RECIPIENT_LABELS, type AnnouncementAttachment, type PostedAnnouncement, type RecipientRole } from '@/lib/announcement-rules';
import type { Auth } from '@/lib/assessments-actions';
import { RichTextEditor } from './rich-text-editor';

const ALL_DEPARTMENTS = '__all__';
const fieldLabel = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground';

async function uploadFile(auth: Auth, file: File, kind: 'image' | 'attachment') {
  const body = new FormData();
  body.append('file', file);
  body.append('kind', kind);
  const headers: Record<string, string> = {};
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
  if (auth.local) headers['x-local-user'] = JSON.stringify(auth.local);
  const res = await fetch('/api/announcements/upload', { method: 'POST', body, headers });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new Error(json?.error || `Could not upload ${file.name}`);
  return json.data as AnnouncementAttachment & { url: string };
}

/** Post or edit an announcement. The server decides which recipients and departments are offered. */
export function PostAnnouncementDialog({ open, onOpenChange, editing }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: PostedAnnouncement | null;
}) {
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [contentText, setContentText] = useState('');
  const [attachments, setAttachments] = useState<AnnouncementAttachment[]>([]);
  const [uploadingAttachments, setUploadingAttachments] = useState(0);
  const [uploadingImages, setUploadingImages] = useState(false);
  const attachInput = useRef<HTMLInputElement>(null);
  const [urgent, setUrgent] = useState(false);
  const [recipients, setRecipients] = useState<RecipientRole[]>([]);
  const [departmentId, setDepartmentId] = useState(ALL_DEPARTMENTS);

  const { data: formResult, isLoading } = useQuery({
    queryKey: ['announcementForm', auth.local?.id],
    queryFn: () => getAnnouncementFormAction(auth),
    enabled: open && ready,
    staleTime: 60_000,
  });
  const form = formResult?.success ? formResult.data : null;
  const roles = (form?.recipients.filter(r => r.value !== 'all').map(r => r.value) || []) as RecipientRole[];
  const hasAllOption = !!form?.recipients.some(r => r.value === 'all');
  const everyoneSelected = roles.length > 0 && roles.every(r => recipients.includes(r));

  // Fill the form each time it opens
  useEffect(() => {
    if (!open) return;
    setTitle(editing?.title || '');
    setContent(editing?.content || '');
    setContentText(editing?.contentText || '');
    setAttachments(editing?.attachments || []);
    setUrgent(editing?.priority === 'urgent');
    setRecipients(editing?.recipientRoles || []);
    setDepartmentId(editing?.departmentId || ALL_DEPARTMENTS);
  }, [open, editing]);

  // Faculty has one possible recipient, so it starts selected
  useEffect(() => {
    if (open && !editing && roles.length === 1) setRecipients(roles);
  }, [open, editing, roles.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: () => saveAnnouncementAction(auth, {
      id: editing?.id, title, content, urgent, recipients, attachments,
      departmentId: departmentId === ALL_DEPARTMENTS ? null : departmentId,
    }),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success(editing ? 'Announcement updated' : 'Announcement posted');
      queryClient.invalidateQueries({ queryKey: ['announcementsFeed'] });
      onOpenChange(false);
    },
    onError: () => toast.error('Could not save the announcement. Please try again.'),
  });

  const toggleRole = (role: RecipientRole) =>
    setRecipients(p => (p.includes(role) ? p.filter(r => r !== role) : [...p, role]));
  const toggleAll = () => setRecipients(everyoneSelected ? [] : roles);

  const recipientText = !recipients.length ? 'Select recipients'
    : hasAllOption && everyoneSelected ? RECIPIENT_LABELS.all
    : roles.filter(r => recipients.includes(r)).map(r => RECIPIENT_LABELS[r]).join(', ');

  const addAttachments = async (files: File[]) => {
    if (attachments.length + files.length > 10) { toast.error('You can attach at most 10 files.'); return; }
    setUploadingAttachments(n => n + files.length);
    await Promise.all(files.map(async (file) => {
      try {
        const { key, name, size } = await uploadFile(auth, file, 'attachment');
        setAttachments(p => [...p, { key, name, size }]);
      } catch (err: any) {
        toast.error(err?.message || `Could not upload ${file.name}`);
      } finally {
        setUploadingAttachments(n => n - 1);
      }
    }));
  };

  const busy = uploadingImages || uploadingAttachments > 0;
  const hasBody = !!contentText.trim() || content.includes('<img') || attachments.length > 0;
  const valid = title.trim().length >= 3 && hasBody && recipients.length > 0 && !busy;
  const singleValue = hasAllOption && everyoneSelected ? 'all' : recipients[0] || '';

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!save.isPending) onOpenChange(o); }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-primary" /> {editing ? 'Edit Announcement' : 'Post Announcement'}
          </DialogTitle>
          <DialogDescription>Only the people you select will see this on their dashboard.</DialogDescription>
        </DialogHeader>

        {formResult && !formResult.success ? (
          <p className="text-xs text-destructive">{formResult.error}</p>
        ) : (
          <div className="space-y-4">
            <div className={`grid grid-cols-1 gap-3 ${form?.showDepartment ? 'sm:grid-cols-2' : ''}`}>
              <div className="space-y-1.5">
                <Label className={fieldLabel}>Recipients</Label>
                {form?.multiSelect ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" className="h-9 w-full justify-between text-xs font-normal rounded-xl">
                        <span className="truncate">{recipientText}</span>
                        <ChevronDown className="w-3.5 h-3.5 opacity-50 shrink-0" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-52 rounded-xl">
                      {form.recipients.map(o => {
                        const checked = o.value === 'all' ? everyoneSelected : recipients.includes(o.value);
                        return (
                          <DropdownMenuItem
                            key={o.value}
                            className="text-xs cursor-pointer"
                            // Keep the menu open so several roles can be ticked
                            onSelect={(e) => { e.preventDefault(); if (o.value === 'all') toggleAll(); else toggleRole(o.value); }}
                          >
                            <span className={`mr-2 flex h-3.5 w-3.5 items-center justify-center rounded border ${checked ? 'bg-primary border-primary text-primary-foreground' : 'border-input'}`}>
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                            {o.label}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Select
                    value={singleValue}
                    disabled={isLoading}
                    onValueChange={(v) => setRecipients(v === 'all' ? roles : [v as RecipientRole])}
                  >
                    <SelectTrigger className="h-9 text-xs rounded-xl"><SelectValue placeholder="Select recipients" /></SelectTrigger>
                    <SelectContent className="rounded-xl text-xs">
                      {form?.recipients.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              </div>

              {form?.showDepartment && (
                <div className="space-y-1.5">
                  <Label className={fieldLabel}>Department</Label>
                  {form.lockedDepartment ? (
                    <Select value={form.lockedDepartment.id} disabled>
                      <SelectTrigger className="h-9 text-xs rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-xl text-xs">
                        <SelectItem value={form.lockedDepartment.id}>{form.lockedDepartment.name}</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <Select value={departmentId} onValueChange={setDepartmentId}>
                      <SelectTrigger className="h-9 text-xs rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-xl text-xs">
                        <SelectItem value={ALL_DEPARTMENTS}>All Departments</SelectItem>
                        {form.departments.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className={fieldLabel}>Title</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="e.g. Mid-semester exam schedule" className="h-9 text-xs rounded-xl" />
            </div>

            <div className="space-y-1.5">
              <Label className={fieldLabel}>Message</Label>
              <RichTextEditor
                key={editing?.id || 'new'}
                initialHtml={editing?.content || ''}
                onChange={(html, text) => { setContent(html); setContentText(text); }}
                uploadImage={async (file) => (await uploadFile(auth, file, 'image')).url}
                onUploadingChange={setUploadingImages}
                placeholder="Write your announcement. Paste or drag images straight in."
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className={fieldLabel}>Attachments</Label>
                <Button type="button" variant="outline" size="sm" className="h-7 text-[11px] gap-1" onClick={() => attachInput.current?.click()}>
                  {uploadingAttachments > 0 ? <Loader2 className="w-3 h-3 animate-spin" /> : <Paperclip className="w-3 h-3" />}
                  Attach files
                </Button>
              </div>
              <input
                ref={attachInput}
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.csv,.zip,.png,.jpg,.jpeg,.gif,.webp"
                className="hidden"
                onChange={(e) => { void addAttachments(Array.from(e.target.files || [])); e.target.value = ''; }}
              />
              {attachments.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {attachments.map(file => (
                    <span key={file.key} className="inline-flex items-center gap-1.5 max-w-full rounded-lg border border-border/70 bg-muted/30 pl-2.5 pr-1 py-1 text-xs">
                      <Paperclip className="w-3 h-3 shrink-0" />
                      <span className="truncate">{file.name}</span>
                      <button type="button" aria-label={`Remove ${file.name}`} className="p-0.5 rounded hover:bg-muted" onClick={() => setAttachments(p => p.filter(a => a.key !== file.key))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[10px] text-muted-foreground">PDF, Word, PowerPoint, Excel, TXT, CSV, ZIP or images, up to 25 MB each.</p>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="accent-primary" />
              Mark as urgent
            </label>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" onClick={() => save.mutate()} disabled={!valid || save.isPending || !form}>
            {save.isPending ? 'Saving…' : editing ? 'Save Changes' : 'Post Announcement'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Button for the Announcements page. Renders nothing for roles that cannot post. */
export function PostAnnouncementButton() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || !canPostAnnouncements(user.role)) return null;
  return (
    <>
      <Button size="sm" className="h-9 gap-1.5 rounded-xl" onClick={() => setOpen(true)}>
        <Megaphone className="w-4 h-4" />
        Post Announcement
      </Button>
      <PostAnnouncementDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
