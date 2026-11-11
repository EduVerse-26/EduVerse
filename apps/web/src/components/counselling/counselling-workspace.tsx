'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageCircle, Search, Users } from 'lucide-react';
import { getInitials, getRelativeTime } from '@eduverse/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth-context';
import { useServerAuth } from '@/lib/use-server-auth';
import { listCounselleesAction } from '@/lib/counselling-actions';
import { YEAR_LABELS } from '@/lib/resource-audience';
import { ChatPanel } from './chat-panel';
import { SelectStudentsDialog } from './select-students-dialog';

/** HOD / Faculty counselling page: their students by year, and a one-to-one chat with each. */
export function CounsellingWorkspace() {
  const { user } = useAuth();
  const { auth, ready } = useServerAuth();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['myCounsellees', user?.id],
    queryFn: () => listCounselleesAction(auth),
    enabled: ready,
    refetchInterval: 8000,
  });
  const students = useMemo(() => (data?.success ? data.data : []), [data]);

  const q = search.trim().toLowerCase();
  const groups = useMemo(() => {
    const shown = students.filter(s => !q || s.name.toLowerCase().includes(q) || s.rollNumber.toLowerCase().includes(q));
    return [1, 2, 3, 4]
      .map(year => ({ year, list: shown.filter(s => s.academicYear === year) }))
      .filter(g => g.list.length);
  }, [students, q]);

  const active = students.find(s => s.id === activeId) || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-foreground">Counseling</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Choose your counselling students from each year and chat with them individually</p>
        </div>
        <Button size="sm" className="h-9 gap-1.5 rounded-xl" onClick={() => setPickerOpen(true)}>
          <Users className="w-4 h-4" />
          Select Students
        </Button>
      </div>

      {data && !data.success && (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{data.error}</p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="border border-border/70 shadow-xs flex flex-col h-[600px]">
          <div className="p-3 border-b border-border/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search my students" className="pl-8 h-9 text-xs rounded-xl" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {isLoading && <div className="p-3 space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>}
            {groups.map(({ year, list }) => (
              <div key={year}>
                <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{YEAR_LABELS[year]} ({list.length})</p>
                {list.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveId(s.id)}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${activeId === s.id ? 'bg-primary/10' : 'hover:bg-muted/40'}`}
                  >
                    <Avatar className="h-8 w-8 rounded-xl border border-border/70">
                      <AvatarFallback className="bg-primary/10 text-primary text-[10px] font-semibold">{getInitials(s.name)}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold truncate">{s.name}</p>
                        {s.lastMessageAt && <span className="text-[10px] text-muted-foreground shrink-0">{getRelativeTime(s.lastMessageAt)}</span>}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] text-muted-foreground truncate">{s.lastMessage || `${s.rollNumber || 'No roll number'}${s.section ? ` • Sec ${s.section}` : ''}`}</p>
                        {s.unread > 0 && (
                          <span className="flex items-center justify-center h-4 min-w-4 px-1 rounded-full text-[10px] font-semibold bg-primary text-primary-foreground shrink-0">{s.unread}</span>
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ))}
            {!isLoading && data?.success && !groups.length && (
              <div className="h-full flex flex-col items-center justify-center text-center p-6">
                <Users className="w-8 h-8 text-muted-foreground mb-2" />
                <p className="text-sm font-semibold">{q ? 'No students match' : 'No students selected'}</p>
                {!q && <p className="text-xs text-muted-foreground mt-1">Click Select Students to choose your counselling students.</p>}
              </div>
            )}
          </div>
        </Card>

        <div className="lg:col-span-2">
          {active ? (
            <ChatPanel key={active.id} studentId={active.id} partnerFallback={active.name} emptyTitle="" emptyText="" />
          ) : (
            <Card className="h-[600px] border border-border/70 shadow-xs">
              <CardContent className="h-full flex flex-col items-center justify-center text-center">
                <MessageCircle className="w-8 h-8 text-muted-foreground mb-2" />
                <p className="text-sm font-semibold">Select a student</p>
                <p className="text-xs text-muted-foreground mt-1">Pick a student from the list to open your chat.</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <SelectStudentsDialog open={pickerOpen} onOpenChange={setPickerOpen} />
    </div>
  );
}
