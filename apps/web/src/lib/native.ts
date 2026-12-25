'use client';

import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

/** True inside the EduVerse Android or iOS app (the Capacitor shell in apps/mobile). */
export function isNativeApp(): boolean {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform();
}

export function nativePlatform(): 'android' | 'ios' | 'web' {
  return typeof window === 'undefined' ? 'web' : (Capacitor.getPlatform() as 'android' | 'ios' | 'web');
}

/**
 * Opens a URL in a new tab on the web, or in the in-app browser (Chrome Custom Tabs / Safari View
 * Controller) in the mobile apps, where window.open does nothing. Files open there for preview,
 * and the system handles downloads.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (isNativeApp()) {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url, presentationStyle: 'popover' });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Sections that the mobile apps leave out: quizzes and coding exams are taken on the website. */
const APP_HIDDEN_SECTIONS = ['quizzes', 'coding-exams'];

/** True for /<role>/quizzes, /<role>/coding-exams and the pages under them. */
export function hiddenInApp(path: string): boolean {
  const section = path.split('?')[0].split('/')[2];
  return !!section && APP_HIDDEN_SECTIONS.includes(section);
}

/** isNativeApp() as React state: false on the server and the first render, so hydration matches. */
export function useIsNativeApp(): boolean {
  const [native, setNative] = useState(false);
  useEffect(() => setNative(isNativeApp()), []);
  return native;
}
