# Koiro Android (`apps/android/`)

Thin Kotlin WebView shell (zero AndroidX dependencies, `minSdk = 34`, `compileSdk = 36`, `targetSdk = 36`, `applicationId = "com.elecmonkey.koiro"`).

## Architecture & Routing

- **Packaged frontend**: `pnpm --filter @koiro/web build:android` builds the frontend with `KOIRO_ANDROID_BUILD=1` (`__ANDROID_SHELL__ = true`) into `apps/web/dist-android` (skipping the desktop CLI installer copy). `PackWebDist` in `app/build.gradle.kts` syncs `apps/web/dist-android` into `assets/dist`. Regular web builds (`apps/web/dist`) compile with `__ANDROID_SHELL__ = false`, tree-shaking out the Android cache manager and native bridge completely.
- **Same-origin interception**: `WebDist` serves `assets/dist` under `https://koiro.elecmonkey.com/` so session cookies and backend `Origin` checks match a regular browser. Content-hashed files under `static/` are served with `Cache-Control: public, max-age=31536000, immutable`; `index.html` stays `no-cache`.
- **Audio disk cache (`AudioCache.kt`)**: Intercepts `GET /api/audio/{versionId}` (excluding `/download`). Cache hits stream directly from `cacheDir/audio-cache/` with full HTTP `206 Partial Content` Range support and trigger a throttled background redirect check to refresh replaced sources; cache misses pass through for instant WebView streaming while downloading the full track in the background. 20 GB LRU cap (trimmed to 18 GB).
- **Immutable image disk cache (`ImageCache.kt`)**: Intercepts public immutable image requests (`/img/<uuid>.<ext>`) and caches them in `cacheDir/img-cache/` (1 GB LRU, trimmed to 850 MB).
- **Native JS bridge (`window.KoiroShell`)**: Exposes async disk-cache inspection, per-track audio deletion, metadata recording (`recordTrackMeta`), and full cache clearing on logout/401.
- **Network pass-through**: Other `/api/*` requests and `/api/audio/{id}/download` hit the network directly.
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
