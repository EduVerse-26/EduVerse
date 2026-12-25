'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useServerAuth } from '@/lib/use-server-auth';
import { startExamSessionAction, recordViolationAction } from '@/lib/exam-session-actions';
import type { ExamKind, ExamSession, ViolationType } from '@/lib/exam-session-store';
import { isNativeApp } from '@/lib/native';

/** Elements inside a container with this attribute may copy/paste — but only text copied inside the exam. */
export const CLIPBOARD_ZONE_ATTR = 'data-exam-clipboard';

const VIOLATION_LABELS: Record<ViolationType, string> = {
  fullscreen_exit: 'You left fullscreen',
  tab_switch: 'You switched to another tab',
  window_blur: 'You switched to another window',
  devtools: 'Developer tools are not allowed',
  paste_blocked: 'Pasting from outside the exam is not allowed',
  copy_blocked: 'Copying is disabled',
};

const normalize = (s: string) => s.replace(/\r\n/g, '\n');

function fullscreenSupported() {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as any;
  return !!(document.fullscreenEnabled || (document as any).webkitFullscreenEnabled) && !!(el.requestFullscreen || el.webkitRequestFullscreen);
}
function isFullscreenNow() {
  if (typeof document === 'undefined') return false;
  return !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
}
async function requestFs() {
  const el = document.documentElement as any;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    return true;
  } catch {
    return false;
  }
}
async function exitFs() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if ((document as any).webkitFullscreenElement) (document as any).webkitExitFullscreen();
  } catch { /* ignore */ }
}

const inZone = (t: EventTarget | null) => t instanceof Element && !!t.closest(`[${CLIPBOARD_ZONE_ATTR}]`);

export interface ExamModeState {
  /** True once the student has started exam mode in this page load. */
  active: boolean;
  session: ExamSession | null;
  isFullscreen: boolean;
  fullscreenAvailable: boolean;
  warning: { message: string; remaining: number } | null;
  starting: boolean;
  /** Starts or resumes the session: the session when the exam may go on, otherwise false. */
  start: () => Promise<ExamSession | false>;
  reenterFullscreen: () => Promise<void>;
  dismissWarning: () => void;
  /** Leave exam mode (after submitting). Exiting fullscreen afterwards is not a violation. */
  finish: () => Promise<void>;
}

export function useExamMode(opts: {
  kind: ExamKind;
  examId: string;
  /** Called once when the exam is terminated for too many violations. Auto-submit here. */
  onTerminate: () => void;
}): ExamModeState {
  const { auth } = useServerAuth();
  const [active, setActive] = useState(false);
  const [session, setSession] = useState<ExamSession | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [warning, setWarning] = useState<ExamModeState['warning']>(null);
  const [starting, setStarting] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(true);

  const activeRef = useRef(false);
  const finishedRef = useRef(false);
  const terminatedRef = useRef(false);
  const lastViolationAt = useRef(0);
  const lastLogAt = useRef(0);
  const clipboardBuffer = useRef('');
  const onTerminateRef = useRef(opts.onTerminate);
  onTerminateRef.current = opts.onTerminate;

  useEffect(() => { setFullscreenAvailable(fullscreenSupported()); }, []);

  const applySession = useCallback((s: ExamSession) => {
    setSession(s);
    if (s.terminated && !terminatedRef.current) {
      terminatedRef.current = true;
      setWarning(null);
      toast.error('Exam ended: you left exam mode too many times. Your answers are being submitted.');
      onTerminateRef.current();
    }
  }, []);

  const violation = useCallback(async (type: ViolationType) => {
    if (!activeRef.current || finishedRef.current || terminatedRef.current) return;
    const counted = type !== 'paste_blocked' && type !== 'copy_blocked';
    const now = Date.now();

    if (!counted) {
      toast.warning(VIOLATION_LABELS[type], { id: 'exam-clipboard' });
      if (now - lastLogAt.current < 5000) return; // log blocked attempts at most every 5s
      lastLogAt.current = now;
    } else {
      // One action (e.g. Alt+Tab) fires several events — count it once
      if (now - lastViolationAt.current < 2500) return;
      lastViolationAt.current = now;
    }

    const res = await recordViolationAction(auth, opts.kind, opts.examId, type);
    if (!res.success) return;
    if (counted && !res.data.terminated) {
      const remaining = Math.max(0, res.data.maxWarnings - res.data.violations);
      setWarning({ message: VIOLATION_LABELS[type], remaining });
    }
    applySession(res.data);
  }, [auth, opts.kind, opts.examId, applySession]);

  const start = useCallback(async () => {
    setStarting(true);
    // Must request fullscreen synchronously within the click handler
    const fsPromise = fullscreenSupported() ? requestFs() : Promise.resolve(true);
    const [fsOk, res] = await Promise.all([fsPromise, startExamSessionAction(auth, opts.kind, opts.examId)]);
    setStarting(false);
    if (!res.success) {
      await exitFs();
      toast.error(res.error);
      return false;
    }
    if (!fsOk) {
      toast.error('Fullscreen was blocked by the browser. Allow fullscreen and try again.');
      return false;
    }
    finishedRef.current = false;
    activeRef.current = true;
    setActive(true);
    setIsFullscreen(isFullscreenNow());
    applySession(res.data);
    if (res.data.violations > 0 && !res.data.terminated) {
      toast.warning(`Resumed with ${res.data.violations} of ${res.data.maxWarnings} warnings used.`);
    }
    // The session (with the server's start time) when the exam may go on; false otherwise
    return res.data.terminated ? false : res.data;
  }, [auth, opts.kind, opts.examId, applySession]);

  const reenterFullscreen = useCallback(async () => {
    if (await requestFs()) setWarning(null);
  }, []);

  const finish = useCallback(async () => {
    finishedRef.current = true;
    activeRef.current = false;
    setActive(false);
    await exitFs();
  }, []);

  // ---------- Event monitoring ----------
  useEffect(() => {
    if (!active) return;

    const onFsChange = () => {
      const fs = isFullscreenNow();
      setIsFullscreen(fs);
      if (!fs && fullscreenSupported()) violation('fullscreen_exit');
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') violation('tab_switch'); };
    const onBlur = () => {
      // Ignore focus moving into an iframe on the same page
      setTimeout(() => { if (!document.hasFocus() && document.visibilityState === 'visible') violation('window_blur'); }, 300);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      // Dev tools / view source / print / save
      if (k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) || (mod && ['u', 'p', 's'].includes(k))) {
        e.preventDefault(); e.stopPropagation();
        if (k === 'f12' || e.shiftKey) violation('devtools');
        return;
      }
      // Clipboard shortcuts are only allowed inside the clipboard zone (code editor)
      if (mod && ['c', 'x', 'v', 'a', 'insert'].includes(k) && !inZone(e.target)) {
        e.preventDefault(); e.stopPropagation();
        if (k !== 'a') violation(k === 'v' ? 'paste_blocked' : 'copy_blocked');
      }
      if (e.shiftKey && k === 'insert' && !inZone(e.target)) { e.preventDefault(); e.stopPropagation(); }
    };

    const onCopyCut = (e: ClipboardEvent) => {
      if (!inZone(e.target)) {
        e.preventDefault(); e.stopPropagation();
        violation('copy_blocked');
      }
    };
    // After the editor has handled copy/cut, remember what was copied (bubble phase)
    const rememberCopy = (e: ClipboardEvent) => {
      if (!inZone(e.target)) return;
      const text = e.clipboardData?.getData('text/plain') || window.getSelection()?.toString() || '';
      if (text) clipboardBuffer.current = normalize(text);
    };
    const onPaste = (e: ClipboardEvent) => {
      const text = normalize(e.clipboardData?.getData('text/plain') || '');
      const allowed = inZone(e.target) && !!text && text === clipboardBuffer.current;
      if (!allowed) {
        e.preventDefault(); e.stopImmediatePropagation();
        violation('paste_blocked');
      }
    };
    const block = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    const onDrop = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); violation('paste_blocked'); };
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('copy', onCopyCut, true);
    window.addEventListener('cut', onCopyCut, true);
    window.addEventListener('copy', rememberCopy);
    window.addEventListener('cut', rememberCopy);
    window.addEventListener('paste', onPaste, true);
    window.addEventListener('contextmenu', block, true);
    window.addEventListener('dragstart', block, true);
    window.addEventListener('drop', onDrop, true);
    window.addEventListener('dragover', block, true);
    window.addEventListener('beforeunload', onBeforeUnload);

    // In the Android and iOS apps, leaving the app (home button, app switcher, notification)
    // counts like switching tabs, even where the web view does not report it.
    let removePause: (() => void) | undefined;
    let disposed = false;
    if (isNativeApp()) {
      import('@capacitor/app').then(({ App }) =>
        App.addListener('pause', () => violation('tab_switch')).then((h) => {
          if (disposed) h.remove();
          else removePause = () => h.remove();
        })
      );
    }

    return () => {
      disposed = true;
      removePause?.();
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('copy', onCopyCut, true);
      window.removeEventListener('cut', onCopyCut, true);
      window.removeEventListener('copy', rememberCopy);
      window.removeEventListener('cut', rememberCopy);
      window.removeEventListener('paste', onPaste, true);
      window.removeEventListener('contextmenu', block, true);
      window.removeEventListener('dragstart', block, true);
      window.removeEventListener('drop', onDrop, true);
      window.removeEventListener('dragover', block, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [active, violation]);

  // Leave fullscreen if the component unmounts mid-exam (e.g. navigation)
  useEffect(() => () => { if (activeRef.current) exitFs(); }, []);

  return {
    active, session, isFullscreen, fullscreenAvailable, warning, starting,
    start, reenterFullscreen, dismissWarning: () => setWarning(null), finish,
  };
}
