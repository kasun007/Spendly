#!/usr/bin/env bash
# Build a standalone, installable Android APK (no Expo Go or dev server needed).
# Requires Android Studio (for its JDK and the Android SDK).
# Output: mobile/dist/spendly-<version>.apk
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export NODE_ENV=production

# android/ is generated from app.json; never edit it by hand.
npx expo prebuild -p android --clean --no-install
echo "sdk.dir=$ANDROID_HOME" > android/local.properties

# Phones from the last ~8 years are arm64; pass ABIS=... to override.
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures="${ABIS:-arm64-v8a}")

version=$(node -p "require('./app.json').expo.version")
mkdir -p dist
cp android/app/build/outputs/apk/release/app-release.apk "dist/spendly-$version.apk"
echo "Built dist/spendly-$version.apk"
