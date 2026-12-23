#!/usr/bin/env bash
# Release smoke test on a booted emulator (CI job `release-smoke`, template: ci/release-smoke.yml).
# Shared by all Cuprum Labs games; based on the scripts from Hexpile and Pourly.
#
# Fails (exit != 0) when the app does not install or start, crashes (FATAL EXCEPTION), hits an ANR,
# is not running after the observation window, or when game-kit ads do not work:
# the smoke build (CL_SMOKE=1, game-kit/smoke) prints `CL_SMOKE ads=<ads.status>` to logcat.
#   pass: "admob", "admob, consent: …"     fail: "demo", "unavailable: …", anything else, no line
#
# Environment problems that are not the game's fault are tolerated:
#  - Google Play Services restarting after boot: wait until the GMS pid is stable; when the system
#    kills the app "… in dying proc com.google.android.gms", relaunch once.
#  - an ANR / error dialog of ANOTHER app (e.g. the launcher on a slow emulator) over MainActivity:
#    warning, dialog closed.
#
# Usage: bash node_modules/game-kit/tools/android-smoke.sh [path/to/app-release.apk]
# Env:   SMOKE_PKG (default: appId from the synced capacitor.config.json), SMOKE_ACTIVITY (.MainActivity),
#        SMOKE_WATCH_SECONDS (30), SMOKE_ADS_SECONDS (120), SMOKE_GMS_WAIT_SECONDS (120),
#        SMOKE_GMS_STABLE_SECONDS (30), SMOKE_CAP_CONFIG, SMOKE_STARTED_MARKER
set -euo pipefail

# Reaching this line means the emulator has booted; CI uses the marker to tell a real smoke failure
# (marker present) from an emulator boot timeout (no marker, retried on a fresh emulator).
if [ -n "${SMOKE_STARTED_MARKER:-}" ]; then
  touch "$SMOKE_STARTED_MARKER"
fi

APK_ARG="${1:-}"
APK="${APK_ARG:-android/app/build/outputs/apk/release/app-release.apk}"
CAP_CONFIG="${SMOKE_CAP_CONFIG:-android/app/src/main/assets/capacitor.config.json}"
ACTIVITY="${SMOKE_ACTIVITY:-.MainActivity}"
WATCH_SECONDS="${SMOKE_WATCH_SECONDS:-30}"
ADS_SECONDS="${SMOKE_ADS_SECONDS:-120}"
[ "$ADS_SECONDS" -ge "$WATCH_SECONDS" ] || ADS_SECONDS="$WATCH_SECONDS"
SMOKE_TAG="CL_SMOKE ads="

PKG="${SMOKE_PKG:-}"
if [ -z "$PKG" ] && [ -f "$CAP_CONFIG" ]; then
  PKG="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).appId || ""))' "$CAP_CONFIG" 2>/dev/null || true)"
fi
if [ -z "$PKG" ]; then
  echo "SMOKE FAIL: package unknown (set SMOKE_PKG or run npx cap sync android so $CAP_CONFIG exists)" >&2
  exit 1
fi

fail() {
  echo "SMOKE FAIL: $*" >&2
  # Lines about the app first (the cause can be older than the generic tail below), then the tail.
  echo "--- logcat lines mentioning $PKG or CL_SMOKE (last 200) ---" >&2
  adb logcat -d -v time 2>/dev/null | grep -E -e "$PKG" -e "CL_SMOKE" | tail -200 >&2 || true
  echo "--- logcat tail (AndroidRuntime/ActivityManager/lmkd/Capacitor/chromium/Ads) ---" >&2
  adb logcat -d -v time 2>/dev/null | grep -E "AndroidRuntime|ActivityManager|WindowManager|lowmemorykiller|lmkd|Capacitor|chromium|Ads" | tail -150 >&2 || true
  exit 1
}

if [ -n "$APK_ARG" ]; then
  [ -f "$APK" ] || fail "APK given as argument not found: $APK"
elif [ ! -f "$APK" ]; then
  APK="$(ls android/app/build/outputs/apk/release/*.apk 2>/dev/null | head -n1 || true)"
fi
[ -n "$APK" ] && [ -f "$APK" ] || fail "release APK not found"

adb wait-for-device
# package manager can lag behind sys.boot_completed on a cold emulator
for _ in $(seq 1 30); do
  adb shell pm path android >/dev/null 2>&1 && break
  sleep 2
done

PKG_RE="${PKG//./\\.}"
LOG_TMP="$(mktemp)"
trap 'rm -f "$LOG_TMP"' EXIT

# On a freshly booted emulator Google Play Services restart a few times; when the GMS process dies,
# the system kills every app using its providers ("Killing …:<pkg> (adj 0): depends on provider
# com.google.android.gms/.fonts.provider.FontsProvider in dying proc com.google.android.gms").
# So wait until the GMS pid stays the same for a while. Not fatal on timeout.
wait_gms_stable() {
  local max="${SMOKE_GMS_WAIT_SECONDS:-120}" need="${SMOKE_GMS_STABLE_SECONDS:-30}"
  local last="" stable=0 t=0 cur
  while [ "$t" -lt "$max" ]; do
    cur="$(adb shell pidof com.google.android.gms 2>/dev/null | tr -d '\r' || true)"
    if [ -n "$cur" ] && [ "$cur" = "$last" ]; then
      stable=$((stable + 5))
      if [ "$stable" -ge "$need" ]; then
        echo "Google Play Services stable (pid $cur) after ${t}s"
        return 0
      fi
    else
      stable=0
      last="$cur"
    fi
    sleep 5
    t=$((t + 5))
  done
  echo "::warning::Google Play Services not stable after ${max}s (pid '${last}'), continuing"
}

# True when logcat (dumped to $LOG_TMP) shows the system killed the app because GMS was dying.
killed_by_dying_gms() {
  adb logcat -d >"$LOG_TMP" 2>/dev/null || true
  grep -qE "Killing [0-9]+:${PKG_RE}[ /].*dying proc com\.google\.android\.gms" "$LOG_TMP"
}

# Last `CL_SMOKE ads=…` value in $LOG_TMP (empty when the game has not reported yet).
ads_status_in_log() {
  grep -o "${SMOKE_TAG}.*" "$LOG_TMP" | tail -n1 | tr -d '\r' | sed "s/^${SMOKE_TAG}//; s/[[:space:]]*\$//" || true
}

# Same rule as adsSmokeVerdict() in game-kit/smoke.
ads_ok() {
  case "$1" in
    admob | "admob, consent: "*) return 0 ;;
    *) return 1 ;;
  esac
}

# Launches MainActivity, watches it for $WATCH_SECONDS and waits (up to $ADS_SECONDS) for the
# CL_SMOKE ads line. Returns 0 when the app survived and ads work, 2 when the system killed it
# because of dying GMS (environment, not the game). Anything else calls fail.
# Logcat is dumped to a file before grepping: with `set -o pipefail`, `adb logcat | grep -q`
# can end with SIGPIPE (141) on a large buffer, which would silently hide a crash or ANR.
ADS_STATUS=""
launch_and_watch() {
  local i p s
  ADS_STATUS=""
  adb logcat -c || true
  echo "Launching $PKG/$ACTIVITY"
  adb shell am start -W -n "$PKG/$ACTIVITY" || fail "am start failed"
  for i in $(seq 1 "$ADS_SECONDS"); do
    sleep 1
    adb logcat -d -b crash >"$LOG_TMP" 2>/dev/null || true
    if grep -qF "$PKG" "$LOG_TMP"; then
      fail "app crashed (FATAL EXCEPTION) after ${i}s"
    fi
    adb logcat -d >"$LOG_TMP" 2>/dev/null || true
    if grep -qE "ANR in ${PKG_RE}( |\$)" "$LOG_TMP"; then
      fail "ANR after ${i}s"
    fi
    if [ -z "$ADS_STATUS" ]; then
      s="$(ads_status_in_log)"
      if [ -n "$s" ]; then
        ADS_STATUS="$s"
        echo "game-kit ads status after ${i}s: $s"
        ads_ok "$s" || fail "game-kit ads do not work: ads=$s (expected admob or 'admob, consent: …')"
      fi
    fi
    # process check from 5 s on (gives am start time to settle), so the dump is close to the event
    if [ "$i" -ge 5 ]; then
      p="$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' || true)"
      if [ -z "$p" ]; then
        killed_by_dying_gms && return 2
        fail "app process died after ${i}s"
      fi
    fi
    if [ "$i" -ge "$WATCH_SECONDS" ] && [ -n "$ADS_STATUS" ]; then
      break
    fi
  done
  [ -n "$ADS_STATUS" ] || fail "no '${SMOKE_TAG}…' line in logcat after ${ADS_SECONDS}s (smokeReport({ ads }) from game-kit/smoke called? built with CL_SMOKE=1? tools/smoke-prepare.mjs run?)"
  pid="$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' || true)"
  if [ -z "$pid" ]; then
    killed_by_dying_gms && return 2
    fail "app is not running at the end of the observation window"
  fi
  return 0
}

wait_gms_stable

echo "Installing $APK"
adb install -r "$APK" || fail "adb install failed"

pid=""
rc=0
launch_and_watch || rc=$?
if [ "$rc" -eq 2 ]; then
  # one retry only: a second GMS-caused kill fails the test (environment too unstable to judge)
  echo "::warning::$PKG was killed by the system because Google Play Services were dying (emulator, not a game failure); relaunching once."
  grep -E "Killing [0-9]+:${PKG_RE}[ /]" "$LOG_TMP" | tail -3 || true
  wait_gms_stable
  rc=0
  launch_and_watch || rc=$?
  [ "$rc" -eq 0 ] || fail "app killed again because Google Play Services were dying (after one relaunch)"
fi

# The focused window (mCurrentFocus) must be MainActivity: mFocusedApp still points at MainActivity
# when a system dialog ("Application Error", ANR, permission prompt) covers it. `dumpsys window`
# can print several mCurrentFocus/mFocusedApp pairs (per display and global), so all are checked.
# An ANR/error dialog of ANOTHER package (e.g. "Application Not Responding:
# com.google.android.apps.nexuslauncher" on a slow emulator) says nothing about the game; it gives
# a warning (and is closed) only when mFocusedApp under it is still the game's MainActivity.
ACT_NAME="${ACTIVITY#.}"
ACT_RE="${ACT_NAME//./\\.}"
MAIN_RE="[ {]$PKG_RE/(\\.|$PKG_RE\\.)${ACT_RE}[} ]"
DIALOG_RE="(Application Not Responding|Application Error): "
dump="$(adb shell dumpsys window | tr -d '\r' || true)"
focus_lines="$(echo "$dump" | grep -F 'mCurrentFocus' || true)"
app_lines="$(echo "$dump" | grep -F 'mFocusedApp' || true)"
echo "$focus_lines"
echo "$app_lines"
[ -n "$focus_lines" ] || fail "mCurrentFocus not found in dumpsys window"
focus_summary="$(echo "$focus_lines" | sed 's/^ *//' | paste -sd ';' -)"
if echo "$focus_lines" | grep -qE "${DIALOG_RE}${PKG_RE}([} ]|\$)"; then
  fail "system dialog for $PKG is shown: $focus_summary"
fi
if echo "$focus_lines" | grep -qE "$MAIN_RE"; then
  :
elif echo "$focus_lines" | grep -qE "$DIALOG_RE" && echo "$app_lines" | grep -qE "$MAIN_RE"; then
  echo "::warning::Another app's system dialog covers $PKG $ACTIVITY (slow emulator, not a game failure): $focus_summary"
  adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
  sleep 2
  adb shell dumpsys window | tr -d '\r' | grep -E 'mCurrentFocus|mFocusedApp' || true
  [ -n "$(adb shell pidof "$PKG" | tr -d '\r' || true)" ] || fail "app is not running after closing the system dialog"
else
  fail "MainActivity is not the focused window ($focus_summary)"
fi

# JS errors are reported, not fatal (WebView console goes through Capacitor/Console)
js_errors="$( (adb logcat -d -s Capacitor/Console:E 2>/dev/null || true) | grep -i "uncaught" || true)"
if [ -n "$js_errors" ]; then
  echo "::warning::JavaScript errors in WebView console:"
  echo "$js_errors"
fi

echo "SMOKE OK: $PKG running (pid $pid), ads=$ADS_STATUS, no crash or ANR"
