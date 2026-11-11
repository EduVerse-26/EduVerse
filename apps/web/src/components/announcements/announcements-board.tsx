'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Megaphone, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { deleteAnnouncementAction, listAnnouncementsAction } from '@/lib/announcement-actions';
import { recipientSummary, type PostedAnnouncement } from '@/lib/announcement-rules';
import { ConfirmDialog } from '@/components/assessments/shared';
import { PostAnnouncementButton, PostAnnouncementDialog } from './post-announcement-dialog';
import { AnnouncementBody } from './announcement-body';

/** Announcements page for Admin, HOD and Faculty: what they received and what they posted. */
export function AnnouncementsBoard({ heading, subheading }: { heading: string; subheading: string }) {
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const canReceive = user?.role !== 'admin'; // Admin is never a recipient
  const [tab, setTab] = useState<'received' | 'sent'>(canReceive ? 'received' : 'sent');
  const [editing, setEditing] = useState<PostedAnnouncement | null>(null);
  const [deleting, setDeleting] = useState<PostedAnnouncement | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['announcementsFeed', user?.id],
    queryFn: () => listAnnouncementsAction(auth),
    enabled: ready,
  });
  const feed = data?.success ? data.data : { received: [], sent: [] };
  const list = tab === 'received' ? feed.received : feed.sent;

  const remove = useMutation({
    mutationFn: (a: PostedAnnouncement) => deleteAnnouncementAction(auth, a.id),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      toast.success('Announcement deleted');
      setDeleting(null);
      queryClient.invalidateQueries({ queryKey: ['announcementsFeed'] });
    },
    onError: () => toast.error('Could not delete the announcement.'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">{heading}</h2>
          <p className="text-xs text-muted-foreground mt-0.5">{subheading}</p>
        </div>
        <PostAnnouncementButton />
      </div>

      {canReceive && (
        <Tabs value={tab} onValueChange={(v) => setTab(v as 'received' | 'sent')}>
          <TabsList className="h-auto p-1 bg-muted/60">
            <TabsTrigger value="received">Received ({feed.received.length})</TabsTrigger>
            <TabsTrigger value="sent">Posted by me ({feed.sent.length})</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {data && !data.success && (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{data.error}</p>
      )}

      <div className="space-y-4">
        {isLoading && [0, 1].map(i => <Skeleton key={i} className="h-32 rounded-2xl" />)}

        {list.map((a) => {
          const isUrgent = a.priority === 'high' || a.priority === 'urgent';
          return (
            <Card key={a.id} className={`border shadow-xs ${isUrgent ? 'border-rose-500/30 bg-rose-500/[0.02]' : 'border-border/70 hover:border-border'}`}>
              <CardHeader className="p-5 pb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <CardTitle className="text-base font-semibold text-foreground">{a.title}</CardTitle>
                  {isUrgent && <Badge variant="destructive" className="text-[10px]">URGENT</Badge>}
                </div>
                <CardDescription className="flex items-center gap-2 mt-1 text-xs flex-wrap">
                  <Calendar className="w-3.5 h-3.5 text-muted-foreground/70" />
                  {new Date(a.createdAt).toLocaleDateString()}
                  <span>•</span>
                  <span>By {a.authorName} <span className="uppercase">({a.authorRole})</span></span>
                  {tab === 'sent' && (
                    <>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1 text-primary"><Users className="w-3 h-3" />{recipientSummary(a)}</span>
                    </>
                  )}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-0 space-y-4">
                <AnnouncementBody announcement={a} />
                {tab === 'sent' && (
                  <div className="flex justify-end gap-2 pt-3 border-t border-border/50">
                    <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setEditing(a)}>Edit Notice</Button>
                    <Button variant="destructive" size="sm" className="h-8 text-xs" onClick={() => setDeleting(a)}>Delete</Button>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}

        {!isLoading && !list.length && data?.success && (
          <div className="py-16 text-center text-muted-foreground flex flex-col items-center border border-border/70 rounded-2xl bg-card">
            <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center mb-3">
              <Megaphone className="w-6 h-6 text-muted-foreground" />
            </div>
            <p className="font-semibold text-sm text-foreground">{tab === 'sent' ? 'No announcements posted yet' : 'No announcements for you'}</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">
              {tab === 'sent' ? 'Use the Post Announcement button above to send your first one.' : 'Announcements addressed to you will appear here.'}
            </p>
          </div>
        )}
      </div>

      <PostAnnouncementDialog open={!!editing} onOpenChange={(o) => { if (!o) setEditing(null); }} editing={editing} />
      <ConfirmDialog
        open={!!deleting}
        title="Delete announcement?"
        description={`"${deleting?.title}" will be removed from every recipient's dashboard.`}
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
