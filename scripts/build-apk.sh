#!/usr/bin/env bash
# Rebuilds the Android app (Trusted Web Activity) with the next version number
# and copies it to public/hama.apk. Website changes do NOT need this — the app
# loads hamma.site live. Rebuild only to change the app's name, icon or colours.
#
# Needs the toolchain and signing key in ~/.hama-android (never commit the key).
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
TOOLS="$HOME/.hama-android"
cd "$TOOLS/twa"
python3 - <<'PY'
import json
p = "twa-manifest.json"; m = json.load(open(p))
m["appVersionCode"] = int(m.get("appVersionCode", 1)) + 1
major, minor, patch = (m.get("appVersionName") or "1.0.0").split(".")
m["appVersionName"] = f"{major}.{minor}.{int(patch) + 1}"
json.dump(m, open(p, "w"), ensure_ascii=False, indent=2)
print("version", m["appVersionName"], "code", m["appVersionCode"])
PY
export JAVA_HOME="$TOOLS/jdk" ANDROID_HOME="$TOOLS/sdk"
BUBBLEWRAP_KEYSTORE_PASSWORD="$(cat "$TOOLS/keystore-password.txt")"
export BUBBLEWRAP_KEYSTORE_PASSWORD BUBBLEWRAP_KEY_PASSWORD="$BUBBLEWRAP_KEYSTORE_PASSWORD"
BW="$TOOLS/bw/node_modules/.bin/bubblewrap"
"$BW" update --skipVersionUpgrade </dev/null
"$BW" build --skipPwaValidation </dev/null
cp app-release-signed.apk "$REPO/public/hama.apk"
echo "Updated public/hama.apk — commit and deploy to publish it."
