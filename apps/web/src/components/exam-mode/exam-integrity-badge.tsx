'use client';

import { ShieldAlert, Ban } from 'lucide-react';
import type { ExamSession } from '@/lib/exam-session-store';

const LABELS: Record<string, string> = {
  fullscreen_exit: 'left fullscreen',
  tab_switch: 'switched tab',
  window_blur: 'switched window',
  devtools: 'tried dev tools',
  paste_blocked: 'blocked paste',
  copy_blocked: 'blocked copy',
};

/** Faculty view of a student's exam-mode record (warnings / termination). */
export function ExamIntegrityBadge({ session }: { session?: ExamSession }) {
  if (!session || (session.violations === 0 && !session.terminated && !session.events.length)) return null;
  const title = session.events.map(e => `${new Date(e.at).toLocaleTimeString()} — ${LABELS[e.type] || e.type}`).join('\n');
  if (session.terminated) {
    return (
      <span title={title} className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-destructive/15 text-destructive">
        <Ban className="w-3 h-3" /> Ended for violations
      </span>
    );
  }
  return (
    <span title={title} className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-md ${session.violations ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400' : 'bg-muted text-muted-foreground'}`}>
      <ShieldAlert className="w-3 h-3" /> {session.violations}/{session.maxWarnings} warnings
    </span>
  );
}
