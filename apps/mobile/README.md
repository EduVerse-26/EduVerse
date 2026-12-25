# EduVerse mobile apps (Android and iOS)

The Android and iOS apps are a native shell (Capacitor 9) around the EduVerse web app. They load the
web app from a URL that you choose, so every portal (admin, HOD, faculty and student), every page and
every server action works in the apps without separate mobile code. A change to the web app reaches
the apps as soon as the web app is deployed, with no new app-store release.

Inside the apps, the web app also:

- opens resources, assignment files and attachments in the in-app browser (Chrome Custom Tabs or
  Safari View Controller), which can preview and download them;
- closes an open dialog or menu with the Android back button, goes back a page, or leaves the app
  from the first page;
- matches the status bar text to the light or dark theme, and keeps content clear of the notch and
  home indicator;
- asks for the camera and microphone in video meetings, and for photos when you upload a file.

| | |
|---|---|
| App ID (both stores) | `com.eduverse.app` |
| App name | EduVerse |
| Android | Android 8.0 (API 26) and later |
| iOS | Swift Package Manager (no CocoaPods needed) |
| Icon and splash sources | `assets/` (`logo.svg`, `splash.svg`) |

## What you need

- **Android:** [Android Studio](https://developer.android.com/studio), with its SDK installed. It
  includes Java.
- **iOS:** a Mac with the full [Xcode](https://apps.apple.com/app/xcode/id497799835) app. The command
  line tools on their own are not enough. Publishing needs an Apple Developer account.
- The EduVerse web app running at a URL the phone can reach.

## 1. Choose the URL the apps load

The apps read `EDUVERSE_URL` when you sync. Run this from `apps/mobile` (or use
`npm run mobile:sync` from the repository root with the same variable).

**Published apps:** deploy the web app (for example to Vercel) and use its HTTPS address:

```bash
EDUVERSE_URL=https://eduverse.example.com npm run sync
```

**Testing on a phone against your own computer:** the phone and computer must be on the same Wi-Fi.

```bash
# Terminal 1, in apps/web: start the dev server so other devices can reach it
npm run dev:lan

# Terminal 2, in apps/mobile: find your computer's IP, then sync
ipconfig getifaddr en0            # for example 192.168.1.20
EDUVERSE_URL=http://192.168.1.20:3000 npm run sync
```

Plain `http://` is allowed only when the URL starts with it, and is meant for local testing. Use
HTTPS for the store builds.

If you run `npm run sync` without `EDUVERSE_URL`, the apps open on a "Can't reach EduVerse" screen.
The same screen appears when the phone is offline.

## 2. Run the apps

```bash
npm run android      # syncs, then opens Android Studio: press Run
npm run ios          # syncs, then opens Xcode: choose a simulator or phone, press Run
```

You can also run straight on a connected device or simulator with `npm run run:android` or
`npm run run:ios`.

## 3. Publish

**Google Play:** in Android Studio, use Build › Generate Signed App Bundle. Upload the `.aab` file to
the Play Console.

**App Store:** in Xcode, set your team under Signing & Capabilities, then use Product › Archive and
upload through the Organizer.

Before the first release:

- Raise the version in both apps: `versionCode` and `versionName` in `android/app/build.gradle`, and
  Version and Build in Xcode.
- Apple reviews apps that mostly show a website closely (guideline 4.2). The native file viewer,
  back-button handling, camera and microphone use, and the sign-in-only campus audience help. Expect
  questions, and give the reviewer a demo login.

## Changing the icon or splash screen

Edit the SVG files in `assets/`, turn them into PNGs, then regenerate every size:

```bash
cd assets
sips -s format png logo.svg --out icon-only.png
sips -s format png logo-fg.svg --out icon-foreground.png
sips -s format png splash.svg --out splash.png && cp splash.png splash-dark.png
cd ..
npx @capacitor/assets generate --iconBackgroundColor '#3049ee' --splashBackgroundColor '#0b1020' \
  --iconBackgroundColorDark '#3049ee' --splashBackgroundColorDark '#0b1020'
rm -rf icons www/manifest.json      # web icons the tool also writes; the apps don't use them
```

## Not included yet

- **Push notifications.** Notifications work while the app is open, through the bell, but not when
  it is closed. Push needs a Firebase project (Android) and an Apple push key (iOS).
- **Offline use.** The apps need a connection, like the website.
- **Quizzes and coding exams.** The apps hide them: the Quizzes and Coding Exams tabs, their
  dashboard cards and links, and their entries in search. A notification or link that leads to one
  shows "Open this on the website" instead. To bring them back, remove the sections from
  `APP_HIDDEN_SECTIONS` in `apps/web/src/lib/native.ts`.
