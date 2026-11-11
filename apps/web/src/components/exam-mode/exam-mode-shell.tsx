'use client';

import { createPortal } from 'react-dom';
import { ShieldAlert, ShieldCheck, Maximize, AlertTriangle, Ban } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ExamModeState } from './use-exam-mode';

/**
 * Full-viewport exam container. While exam mode is active it covers the dashboard,
 * shows the warning counter, and blocks the exam whenever fullscreen is lost.
 */
export function ExamModeShell({ exam, title, children }: { exam: ExamModeState; title: string; children: React.ReactNode }) {
  if (!exam.active) return <>{children}</>;
  // Render into <body>: a transformed/animated ancestor (e.g. the dashboard's fade-in wrapper)
  // would otherwise become the containing block for `position: fixed` and collapse the exam to 0px.
  if (typeof document === 'undefined') return null;
  return createPortal(<ExamModeShellInner exam={exam} title={title}>{children}</ExamModeShellInner>, document.body);
}

function ExamModeShellInner({ exam, title, children }: { exam: ExamModeState; title: string; children: React.ReactNode }) {

  const s = exam.session;
  const used = s?.violations ?? 0;
  const max = s?.maxWarnings ?? 3;
  const terminated = !!s?.terminated;
  const needsFullscreen = exam.fullscreenAvailable && !exam.isFullscreen && !terminated;

  return (
    <div className="fixed inset-0 z-[100] bg-background flex flex-col select-none">
      {/* Exam mode bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-1.5 border-b border-border bg-card text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-semibold truncate">Exam mode • {title}</span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline text-muted-foreground">Copy/paste disabled • Stay in fullscreen</span>
          <span className={`flex items-center gap-1 px-2 py-0.5 rounded-md font-medium ${used === 0 ? 'bg-muted' : used >= max ? 'bg-destructive/15 text-destructive' : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}`}>
            <ShieldAlert className="w-3.5 h-3.5" /> Warnings {used}/{max}
          </span>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4">{children}</div>

      {/* Blocking overlay while out of fullscreen */}
      {needsFullscreen && (
        <div className="absolute inset-0 z-[110] bg-background/95 backdrop-blur flex items-center justify-center p-6">
          <div className="max-w-md text-center space-y-4">
            <AlertTriangle className="w-12 h-12 mx-auto text-amber-500" />
            <h2 className="text-xl font-bold">You left fullscreen</h2>
            <p className="text-sm text-muted-foreground">
              {exam.warning
                ? `${exam.warning.message}. This was warning ${used} of ${max}. `
                : ''}
              {max - used > 0
                ? `You have ${max - used} warning${max - used === 1 ? '' : 's'} left. The next violation after that ends your exam and submits your answers.`
                : 'This is your final warning. Any further violation will end your exam and submit your answers.'}
            </p>
            <Button size="lg" className="gap-2" onClick={exam.reenterFullscreen}>
              <Maximize className="w-4 h-4" /> Return to fullscreen
            </Button>
          </div>
        </div>
      )}

      {/* Warning dialog (e.g. after a tab switch while still in fullscreen) */}
      {!needsFullscreen && exam.warning && !terminated && (
        <div className="absolute inset-0 z-[110] bg-background/80 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-amber-500/40 bg-card p-6 text-center space-y-3 shadow-lg">
            <AlertTriangle className="w-10 h-10 mx-auto text-amber-500" />
            <h2 className="text-lg font-bold">Warning {used} of {max}</h2>
            <p className="text-sm text-muted-foreground">
              {exam.warning.message}. Leaving the exam screen is recorded and shown to your faculty.
              {exam.warning.remaining === 0
                ? ' This is your final warning — the next violation ends your exam.'
                : ` ${exam.warning.remaining} warning${exam.warning.remaining === 1 ? '' : 's'} left.`}
            </p>
            <Button onClick={exam.dismissWarning}>I understand</Button>
          </div>
        </div>
      )}

      {terminated && (
        <div className="absolute inset-0 z-[120] bg-background/95 flex items-center justify-center p-6">
          <div className="max-w-md text-center space-y-3">
            <Ban className="w-12 h-12 mx-auto text-destructive" />
            <h2 className="text-xl font-bold">Exam ended</h2>
            <p className="text-sm text-muted-foreground">
              You left exam mode more than {max} times. Your answers have been submitted automatically and your faculty has been notified.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

/** Rules shown on the start screen. */
export function ExamModeRules({ maxWarnings = 3 }: { maxWarnings?: number }) {
  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-1.5 text-xs">
      <p className="font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
        <ShieldAlert className="w-4 h-4" /> Exam mode rules
      </p>
      <ul className="list-disc pl-5 space-y-0.5 text-muted-foreground">
        <li>The exam opens in <strong className="text-foreground">fullscreen</strong>. Stay in it until you submit.</li>
        <li>Leaving fullscreen, switching tabs or switching windows counts as a violation.</li>
        <li>You get <strong className="text-foreground">{maxWarnings} warnings</strong>. The next violation <strong className="text-foreground">ends the exam and submits automatically</strong>.</li>
        <li>Copy, paste, right-click and developer tools are disabled. In the code editor you can copy and paste your own code, but not text from outside.</li>
        <li>Warnings are saved — refreshing the page does not reset them — and your faculty can see them.</li>
      </ul>
    </div>
  );
}
