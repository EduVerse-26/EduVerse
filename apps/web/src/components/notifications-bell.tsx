'use client';

import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bell, BookOpen, ClipboardCheck, Code2, FileText, HelpCircle, Megaphone, MessageCircle, RotateCcw, Video,
} from 'lucide-react';
import { getRelativeTime } from '@eduverse/utils';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useServerAuth } from '@/lib/use-server-auth';
import { useNotifications } from '@/lib/use-notifications';
import { markAllNotificationsReadAction, markNotificationReadAction } from '@/lib/notification-actions';
import type { AppNotification } from '@/lib/notification-store';

const ICONS: Record<string, React.ElementType> = {
  announcement: Megaphone, quiz: HelpCircle, coding_exam: Code2, assignment: FileText,
  grade: ClipboardCheck, resource: BookOpen, counselling: MessageCircle, reattempt: RotateCcw, meeting: Video, attendance: ClipboardCheck,
};

/** Header bell for every role. */
export function NotificationsBell() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { auth } = useServerAuth();
  const { items, unread, error, isLoading } = useNotifications();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });

  const markOne = useMutation({ mutationFn: (id: string) => markNotificationReadAction(auth, id), onSuccess: refresh });
  const markAll = useMutation({ mutationFn: () => markAllNotificationsReadAction(auth), onSuccess: refresh });

  const open = (n: AppNotification) => {
    if (!n.readAt) markOne.mutate(n.id);
    if (n.link?.startsWith('/')) router.push(n.link);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
          className="relative rounded-full h-10 w-10 text-muted-foreground hover:text-foreground"
        >
          <Bell className="w-4 h-4" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center h-4 min-w-4 px-1 rounded-full text-[9px] font-semibold bg-primary text-primary-foreground">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[22rem] max-w-[calc(100vw-2rem)] rounded-2xl p-0 shadow-card border-border/80 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border/70">
          <p className="text-sm font-semibold text-foreground">Notifications</p>
          {unread > 0 && (
            <button type="button" className="text-[11px] font-medium text-primary hover:underline disabled:opacity-50" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
              Mark all as read
            </button>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {error && <p className="p-4 text-xs text-destructive">{error}</p>}
          {!error && !isLoading && !items.length && (
            <div className="p-8 text-center">
              <Bell className="w-6 h-6 mx-auto text-muted-foreground mb-2" />
              <p className="text-xs font-medium text-foreground">You&apos;re all caught up</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">New activity will appear here.</p>
            </div>
          )}
          {items.map(n => {
            const Icon = ICONS[n.category] || Bell;
            return (
              <DropdownMenuItem
                key={n.id}
                onSelect={() => open(n)}
                className={`flex items-start gap-3 px-4 py-3 rounded-none cursor-pointer border-b border-border/40 last:border-0 ${n.readAt ? '' : 'bg-primary/[0.04]'}`}
              >
                <span className="mt-0.5 w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-semibold text-foreground">{n.title}</span>
                  {n.message && <span className="block text-[11px] text-muted-foreground line-clamp-2 mt-0.5">{n.message}</span>}
                  <span className="block text-[10px] text-muted-foreground/70 mt-1">{getRelativeTime(n.createdAt)}</span>
                </span>
                {!n.readAt && <span className="mt-1.5 w-2 h-2 rounded-full bg-primary shrink-0" aria-label="Unread" />}
              </DropdownMenuItem>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
