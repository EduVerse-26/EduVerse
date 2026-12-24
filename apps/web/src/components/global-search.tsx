'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CornerDownLeft, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { NavItem } from '@eduverse/config';

/** Extra words people type for each page (matched on the last part of its address). */
const KEYWORDS: Record<string, string> = {
  admin: 'home overview dashboard', hod: 'home overview dashboard', faculty: 'home overview dashboard today classes', student: 'home overview dashboard',
  departments: 'branches department create', 'hod-management': 'heads hod assign department', users: 'accounts people members delete',
  settings: 'college institution academic year contact', announcements: 'notice circular news post message',
  students: 'learners roll number section bulk upload excel', courses: 'subjects allocation assign faculty',
  timetable: 'schedule periods classes week', performance: 'results analytics progress report grades',
  counseling: 'counselling mentor mentee chat messages', meetings: 'video call online class live meet',
  attendance: 'present absent register', post: 'take mark attendance today', view: 'attendance report history percentage',
  resources: 'notes study material pdf slides files upload download', assignments: 'homework submission grade tasks',
  quizzes: 'mcq test quiz exam', 'coding-exams': 'programming code coding test exam lab', marks: 'internal marks mid assignment pedagogy grades csv import',
  profile: 'my account details phone', 'change-password': 'password reset security',
};

export interface SearchAction { label: string; hint: string; icon: React.ComponentType<{ className?: string }>; run: () => void; keywords?: string }

interface Entry { key: string; label: string; hint: string; icon: React.ComponentType<{ className?: string }>; words: string; run: () => void }

/** Header search: find any page or action of the current dashboard. Opens with ⌘K / Ctrl+K. */
export function GlobalSearch({ navItems, iconFor, actions }: {
  navItems: NavItem[];
  iconFor: (name: string) => React.ComponentType<{ className?: string }>;
  actions: SearchAction[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const entries = useMemo<Entry[]>(() => {
    const pages: Entry[] = [];
    const add = (item: NavItem, parent?: NavItem) => {
      const tail = item.href.split('/').filter(Boolean).pop() || '';
      pages.push({
        key: item.href, label: parent ? `${parent.label} › ${item.label}` : item.label, hint: 'Page',
        icon: iconFor(item.icon), words: `${item.label} ${parent?.label || ''} ${KEYWORDS[tail] || ''}`,
        run: () => router.push(item.href),
      });
    };
    navItems.forEach(item => { if (item.children?.length) item.children.forEach(c => add(c, item)); else add(item); });
    const extra: Entry[] = actions.map(a => ({ key: `action:${a.label}`, label: a.label, hint: a.hint, icon: a.icon, words: `${a.label} ${a.keywords || ''}`, run: a.run }));
    return [...pages, ...extra];
  }, [navItems, actions, iconFor, router]);

  const results = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return entries;
    return entries
      .map(e => {
        const label = e.label.toLowerCase(), words = e.words.toLowerCase();
        if (!terms.every(t => words.includes(t) || label.includes(t))) return null;
        // Best first: label starts with the query, then label contains it, then keyword matches
        const score = label.startsWith(terms[0]) ? 0 : terms.every(t => label.includes(t)) ? 1 : 2;
        return { e, score };
      })
      .filter((x): x is { e: Entry; score: number } => !!x)
      .sort((a, b) => a.score - b.score)
      .map(x => x.e);
  }, [entries, query]);

  useEffect(() => { setActive(0); }, [query, open]);
  useEffect(() => { listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const choose = (e?: Entry) => { if (!e) return; setOpen(false); setQuery(''); e.run(); };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden md:flex items-center gap-2 px-4 h-10 rounded-full bg-background shadow-inset text-sm text-muted-foreground min-w-[240px] hover:text-foreground transition-colors"
        aria-label="Search pages and actions"
      >
        <Search className="w-3.5 h-3.5" />
        <span className="text-xs">Search pages, actions…</span>
        <kbd className="ml-auto text-[10px] bg-card px-1.5 py-0.5 rounded-md shadow-raised-sm font-mono">⌘K</kbd>
      </button>
      <button type="button" onClick={() => setOpen(true)} className="md:hidden p-2 rounded-full text-muted-foreground hover:text-foreground" aria-label="Search">
        <Search className="w-5 h-5" />
      </button>

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(''); }}>
        <DialogContent className="sm:max-w-lg p-0 gap-0 overflow-hidden">
          <DialogTitle className="sr-only">Search</DialogTitle>
          <div className="flex items-center gap-2 px-4 border-b border-border/70">
            <Search className="w-4 h-4 text-muted-foreground shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(i + 1, results.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); choose(results[active]); }
              }}
              placeholder="Search pages and actions, e.g. attendance, marks, notes…"
              className="flex-1 h-12 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div ref={listRef} className="max-h-80 overflow-y-auto p-2">
            {results.map((e, i) => {
              const Icon = e.icon;
              return (
                <button
                  key={e.key}
                  type="button"
                  data-index={i}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(e)}
                  className={cn('w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm', i === active ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-muted/50')}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="flex-1 truncate">{e.label}</span>
                  <span className="text-[10px] text-muted-foreground">{e.hint}</span>
                  {i === active && <CornerDownLeft className="w-3.5 h-3.5 text-muted-foreground" />}
                </button>
              );
            })}
            {!results.length && <p className="py-8 text-center text-xs text-muted-foreground">Nothing matches &ldquo;{query}&rdquo;.</p>}
          </div>
          <div className="flex items-center gap-3 px-4 py-2 border-t border-border/70 text-[10px] text-muted-foreground">
            <span>↑↓ to move</span><span>Enter to open</span><span>Esc to close</span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

