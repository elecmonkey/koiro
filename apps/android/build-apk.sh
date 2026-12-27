#!/bin/sh
# Builds the signed APK from apps/web/dist. `pnpm apk` in the repository root builds the web app first.
set -eu
cd "$(dirname "$0")"

if [ ! -f keystore.properties ]; then
  echo "apps/android/keystore.properties is missing, so the APK cannot be signed." >&2
  exit 1
fi

if [ -z "${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}" ]; then
  echo "ANDROID_HOME (or ANDROID_SDK_ROOT) is not set. Point it to your Android SDK directory." >&2
  exit 1
fi

if [ -z "${JAVA_HOME:-}" ]; then
  echo "JAVA_HOME is not set. Point it to a JDK 17+ installation (e.g. Android Studio's JBR)." >&2
  exit 1
fi

./gradlew assembleRelease --console=plain --quiet
mv app/build/outputs/apk/release/app-release.apk app/build/outputs/apk/release/koiro.apk
echo "$PWD/app/build/outputs/apk/release/koiro.apk"
