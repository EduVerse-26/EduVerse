import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The apps load the EduVerse web app from EDUVERSE_URL, so every page and server action of the
 * web app works unchanged. Set it before `npm run sync`:
 *
 *   EDUVERSE_URL=https://eduverse.example.com npm run sync        (production)
 *   EDUVERSE_URL=http://192.168.1.20:3000 npm run sync            (dev server on your Wi-Fi)
 *
 * Without it, the apps show the screen in www/index.html, which explains what to set.
 */
const serverUrl = process.env.EDUVERSE_URL?.trim().replace(/\/+$/, '');

const config: CapacitorConfig = {
  appId: 'com.eduverse.app',
  appName: 'EduVerse',
  webDir: 'www',
  server: serverUrl
    ? {
        url: serverUrl,
        // Plain http is only for a dev server on the local network.
        cleartext: serverUrl.startsWith('http://'),
        allowNavigation: [new URL(serverUrl).host],
        errorPath: 'index.html',
      }
    : undefined,
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: 'never',
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    SystemBars: {
      // Android: the web app uses viewport-fit=cover and env(safe-area-inset-*) itself.
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
    },
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#0b1020',
      showSpinner: false,
    },
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: true,
    },
  },
};

export default config;
