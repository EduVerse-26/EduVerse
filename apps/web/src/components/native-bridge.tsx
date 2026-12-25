'use client';

import { useEffect } from 'react';
import { useTheme } from 'next-themes';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { isNativeApp, nativePlatform } from '@/lib/native';

/**
 * Glue for the Android and iOS apps. Does nothing in a normal browser.
 * - Marks <html> with `native-app` and `native-android`/`native-ios` for CSS.
 * - Hides the splash screen once the page has loaded.
 * - Keeps the status bar readable in light and dark theme.
 * - Android back button: goes back in history, or leaves the app on the first page.
 */
export function NativeBridge() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!isNativeApp()) return;
    const root = document.documentElement;
    root.classList.add('native-app', `native-${nativePlatform()}`);

    let removeBack: (() => void) | undefined;
    (async () => {
      const [{ SplashScreen }, { App }] = await Promise.all([
        import('@capacitor/splash-screen'),
        import('@capacitor/app'),
      ]);
      SplashScreen.hide().catch(() => {});
      const handle = await App.addListener('backButton', ({ canGoBack }) => {
        // Close an open dialog or menu first, like a normal Android app
        const open = document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]');
        if (open) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return;
        }
        if (canGoBack) window.history.back();
        else App.exitApp();
      });
      removeBack = () => handle.remove();
    })();

    return () => removeBack?.();
  }, []);

  useEffect(() => {
    if (!isNativeApp() || !resolvedTheme) return;
    // Dark = light status-bar text, for the dark theme. The page draws edge to edge
    // (viewport-fit=cover) and keeps clear of the bars with env(safe-area-inset-*).
    SystemBars.setStyle({ style: resolvedTheme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }, [resolvedTheme]);

  return null;
}
