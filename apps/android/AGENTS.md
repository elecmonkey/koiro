# Koiro Android (`apps/android/`)

Thin Kotlin WebView shell (zero AndroidX dependencies, `minSdk = 34`, `compileSdk = 36`, `targetSdk = 36`, `applicationId = "com.elecmonkey.koiro"`).

## Architecture & Routing

- **Packaged frontend**: `PackWebDist` in `app/build.gradle.kts` copies `apps/web/dist` into `assets/dist`, excluding `downloads/` (desktop CLI installer).
- **Same-origin interception**: `WebDist` serves `assets/dist` under `https://koiro.elecmonkey.com/` so session cookies and backend `Origin` checks match a regular browser. Content-hashed files under `static/` are served with `Cache-Control: public, max-age=31536000, immutable`; `index.html` stays `no-cache`.
- **Immutable image disk cache**: `ImageCache` intercepts public immutable image requests (`/img/<uuid>.<ext>`) and caches them in `cacheDir/img-cache/` (150 MB LRU, trimmed to 120 MB) so previously viewed covers and avatars load instantaneously even offline.
- **Network pass-through**: `/api/*` and signed audio URLs bypass local caches and hit the network directly.
- **SPA fallback**: `WebDist` tries opening the exact asset path first, returns `404` for missing files under `static/`, and falls back to `index.html` for all other routes (so routes containing dots such as `/staff/V.K克` still resolve).

## WebView & Platform Behaviors (`MainActivity.kt`)

- **File uploads**: `WebChromeClient.onShowFileChooser` + `onActivityResult` handles single/multiple file selection for cover art, audio files, avatars, and LRC imports.
- **Audio downloads**: `DownloadListener` hands download URLs to Android's `DownloadManager` with the current WebView `Cookie` and `User-Agent`, writing to `DIRECTORY_DOWNLOADS` (no storage permission needed on API 34+).
- **Media & navigation**: `mediaPlaybackRequiresUserGesture = false`; Android 14+ `OnBackInvokedDispatcher` calls `webView.goBack()` or `moveTaskToBack(true)`; `CookieManager.getInstance().flush()` runs in `onStop()`; external links open via `Intent.ACTION_VIEW`.
- **Insets & palette**: `WindowInsets` pads `systemBars | displayCutout | ime`. `res/values/colors.xml` (`#F6F3EF` background, `#FDFAF6` icon background, `#1F1A16` foreground) mirrors `apps/web/src/theme.ts`, and `ic_launcher_foreground.xml` / `ic_launcher_monochrome.xml` mirror `apps/web/public/icon.svg`.

## Build & Signing

Requires `JAVA_HOME` (JDK 17+) and `ANDROID_HOME` (or `ANDROID_SDK_ROOT`) with Android SDK 36 installed.

```sh
pnpm apk                             # From repo root: builds @koiro/web then signed release APK
pnpm --filter @koiro/android build   # Re-pack APK only (requires existing apps/web/dist)
./gradlew assembleDebug              # From apps/android: unsigned debug build without keystore
```

- Release output: `apps/android/app/build/outputs/apk/release/app-release.apk`.
- Signing uses untracked local files `keystore/koiro-release.jks` and `keystore.properties` (ignored by `.gitignore`). Back them up separately—losing the keystore prevents in-place upgrades.
