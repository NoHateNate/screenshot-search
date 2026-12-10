#!/usr/bin/env bash
# Builds the Android project from the web app in the repo root. Run from anywhere.
# Usage: android-app/prepare.sh [versionName] [versionCode]
# Needs Node 24+. The generated android/ and www/ folders are not committed.
set -euo pipefail
cd "$(dirname "$0")"
VERSION_NAME="${1:-1.0.0}"
VERSION_CODE="${2:-1}"

rm -rf www android
mkdir www
# The app ships the same files the web page serves, minus tests and dev files.
tar -C .. -cf - \
  --exclude='./.git' --exclude='./.github' --exclude='./android-app' \
  --exclude='./node_modules' --exclude='./benchmark' --exclude='./samples' \
  --exclude='*.test.js' --exclude='*.md' --exclude='./package.json' \
  --exclude='./LICENSE' --exclude='./.gitignore' --exclude='./docs' . | tar -C www -xf -
mkdir -p www/docs && cp ../docs/demo.gif www/docs/demo.gif

npm ci
npx cap add android
cp -R res/. android/app/src/main/res/

# Set the version shown in Android settings.
sed -i -E "s/versionCode [0-9]+/versionCode ${VERSION_CODE}/; s/versionName \"[^\"]*\"/versionName \"${VERSION_NAME}\"/" android/app/build.gradle
grep -E "versionCode|versionName" android/app/build.gradle
