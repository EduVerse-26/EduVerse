'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Send } from 'lucide-react';
import { toast } from 'sonner';
import { getInitials, getRelativeTime } from '@eduverse/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { getCounsellingThreadAction, sendCounsellingMessageAction } from '@/lib/counselling-actions';
import type { ChatPartner } from '@/lib/counselling-rules';

const POLL_MS = 4000;

/**
 * One-to-one chat. Staff pass the `studentId`; a student passes nothing and the server finds their
 * counsellor. New messages arrive by polling while the tab is visible.
 */
export function ChatPanel({ studentId, partnerFallback, emptyTitle, emptyText, onPartner }: {
  studentId?: string;
  partnerFallback?: string;
  emptyTitle: string;
  emptyText: string;
  onPartner?: (partner: ChatPartner | null) => void;
}) {
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const scroller = useRef<HTMLDivElement>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['counsellingThread', studentId || 'mine'],
    queryFn: () => getCounsellingThreadAction(auth, studentId),
    enabled: ready,
    refetchInterval: POLL_MS,
  });
  const thread = data?.success ? data.data : null;
  const messages = thread?.messages || [];
  const partner = thread?.partner || null;

  useEffect(() => { if (thread) onPartner?.(partner); }, [partner?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opening a chat clears its unread badge in the student list
  useEffect(() => {
    if (thread?.markedRead) queryClient.invalidateQueries({ queryKey: ['myCounsellees'] });
  }, [thread?.markedRead, messages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the newest message in view (scrolls only the message list, not the page)
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [messages.length, studentId]);

  const send = useMutation({
    mutationFn: (content: string) => sendCounsellingMessageAction(auth, { studentId, content }),
    onSuccess: (res) => {
      if (!res.success) { toast.error(res.error); return; }
      setText('');
      queryClient.invalidateQueries({ queryKey: ['counsellingThread', studentId || 'mine'] });
      queryClient.invalidateQueries({ queryKey: ['myCounsellees'] });
    },
    onError: () => toast.error('Could not send your message. Please try again.'),
  });

  const name = partner?.name || partnerFallback || '';
  const noPartner = !!thread && !partner && !studentId;
  const lastMine = [...messages].reverse().find(m => m.senderId === user?.id);

  return (
    <Card className="flex flex-col h-[600px] border border-border/70 shadow-xs">
      <CardHeader className="border-b border-border/70 py-3.5 px-6">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar className="h-9 w-9 rounded-xl border border-border/70">
            <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">{name ? getInitials(name) : '?'}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <CardTitle className="text-sm font-semibold text-foreground truncate">{name || (noPartner ? 'No counsellor assigned' : 'Loading…')}</CardTitle>
            {partner?.detail && <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{partner.detail}</p>}
          </div>
        </div>
      </CardHeader>

      <CardContent ref={scroller} className="flex-1 overflow-y-auto p-4 md:p-6 space-y-3.5 bg-background/50">
        {data && !data.success && <p className="text-xs text-destructive">{data.error}</p>}
        {!isLoading && data?.success && !messages.length && (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <MessageCircle className="w-8 h-8 text-muted-foreground mb-2" />
            <p className="text-sm font-semibold">{noPartner ? emptyTitle : 'No messages yet'}</p>
            <p className="text-xs text-muted-foreground mt-1 max-w-xs">{noPartner ? emptyText : 'Send the first message to start the conversation.'}</p>
          </div>
        )}
        {messages.map((msg) => {
          const mine = msg.senderId === user?.id;
          return (
            <div key={msg.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 shadow-xs ${mine ? 'bg-primary text-primary-foreground rounded-br-sm' : 'bg-muted/70 text-foreground border border-border/60 rounded-bl-sm'}`}>
                <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">{msg.content}</p>
                <p className={`text-[10px] mt-1 text-right ${mine ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
                  {getRelativeTime(msg.createdAt)}{mine && msg.id === lastMine?.id && msg.readAt ? ' • Seen' : ''}
                </p>
              </div>
            </div>
          );
        })}
      </CardContent>

      <div className="p-4 border-t border-border/70 bg-card rounded-b-2xl">
        <form
          onSubmit={(e) => { e.preventDefault(); if (text.trim() && !send.isPending) send.mutate(text); }}
          className="flex items-center gap-2"
        >
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={4000}
            disabled={noPartner}
            placeholder={noPartner ? 'You can chat once a counsellor selects you' : 'Write a message…'}
            className="flex-1 h-10"
          />
          <Button type="submit" size="icon" aria-label="Send message" disabled={!text.trim() || send.isPending || noPartner} className="h-10 w-10 shrink-0">
            <Send className="w-4 h-4" />
          </Button>
        </form>
      </div>
    </Card>
  );
}
