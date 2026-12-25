'use client';

import { toast } from 'sonner';
import { isNativeApp, openExternalUrl } from '@/lib/native';

type LinkResult = { success: true; data: { url: string } } | { success: false; error: string };

/**
 * Opens (or downloads) a file through a short-lived signed link from a server action.
 * On the web the new tab is opened before the request so the browser does not treat it as a pop-up.
 * In the mobile apps the file opens in the in-app browser, which also handles downloads.
 */
export async function openFileLink(getLink: () => Promise<LinkResult>, mode: 'open' | 'download' = 'open') {
  const native = isNativeApp();
  const win = mode === 'open' && !native ? window.open('about:blank', '_blank') : null;
  let res: LinkResult;
  try {
    res = await getLink();
  } catch (e: any) {
    res = { success: false, error: e?.message || 'Could not open the file.' };
  }
  if (!res.success) {
    win?.close();
    toast.error(res.error);
    return false;
  }
  if (native) {
    await openExternalUrl(res.data.url);
  } else if (mode === 'download') {
    const a = document.createElement('a');
    a.href = res.data.url;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } else if (win) {
    win.opener = null;
    win.location.href = res.data.url;
  } else {
    window.open(res.data.url, '_blank', 'noopener,noreferrer');
  }
  return true;
}
