> **Retired:** Pickle and Bird usage tracking is disabled. The following is historical design documentation only. Do not run collectors or provision devices. Chat, delegation and reporting remain supported. Existing observations are not deleted.

# Pickle / NAVER Bird automatic quota collection (F43)
 
## Pickle: no Android dependency if authenticated usage events are available
The vendored openpickle client exposes GET /api/events and typed usage/credits or plan/credits events, including daily allowance, used, remaining and reset timestamp. It does not expose a verified read-only dedicated quota API; GET /api/sync has rooms/revision only. POST /api/session creates a session and is deliberately not used for polling. Existing chat bridge already collects usage events. The new quota-only mode shares the same PID lock and rotating login session, makes no chat/model calls, and does not change the Slack bridge.
 
On the Mac after both branches are coordinated/merged, with no active native bridge:
 
- `cd ~/projects/aigit-gemini && launchctl list | grep -E 'pickle-bridge|pickle-slack-bridge'`
- `cd ~/projects/aigit-gemini && node pickle-bridge.mjs status`
- If not authenticated, use existing normal passkey login `cd ~/projects/aigit-gemini && node pickle-bridge.mjs login` (requires the user's interactive phone approval).
- `cd ~/projects/aigit-gemini && node pickle-bridge.mjs quota-check` (up to 30 seconds; numeric result only; missing event is not 0).
- If an actual observation matches the app, run `cd ~/projects/aigit-gemini && node pickle-bridge.mjs quota-run` as a long-running process. It listens without prompts; reconnects at most every 15 minutes when healthy, backs off after disconnects. A separate native chat bridge must not run concurrently. Existing Slack reporting is unaffected.
- Confirm behavior when no event arrives, actual app activity changes the number, reset, restart and 30-minute expiry. If quota-only streams do not receive initial or changing usage events, use Android collector instead. Once proven, register quota-run as a user LaunchAgent (not installed by this branch).
 
## Android fallback / Bird
Official Bird documentation states a daily 04:00 KST reset and usage in Settings; no verified public account usage API or PC app at 2026-12-21. Official package IDs: [Bird](https://play.google.com/store/apps/details?id=com.naver.nep), [Pickle](https://play.google.com/store/apps/details?id=com.pickle.client). Bird [usage policy](https://help.naver.com/service/30057/contents/25863?lang=ko). No traffic interception, private endpoint guessing, or AI self-reported estimated values.
 
Use a signed-in, authorized Android device through USB ADB (prefer a spare dedicated device; no container/emulator required). Normal app account and screen lock remain user-controlled; no automatic unlock, login, app launch, coupon/reset or purchase. Only exact expected package/current usage page, known daily reset and a single percentage are accepted; no 7-day bar values, full UI, credentials or screenshots stored or logged. XML temporary file is removed after the local read. Numeric observations go to a 0600 file in AGENTTALK_HOME; same AIGIT owner usage endpoint merges them, independently of chat.
 
Mac verification commands (do not run on production until coordinated):
 
- `command -v adb` — if missing, install Android SDK Platform Tools by normal means (e.g. `brew install --cask android-platform-tools` if approved).
- Enable USB debugging on the intended Android device only, connect cable, confirm authorization on phone.
- `adb devices -l` — select authorized USB serial; no network ADB. Do not send serial or full device logs to chat.
- Manually open Bird Settings → Usage/Storage. Read current displayed usage once using `cd ~/projects/aigit-gemini && node android-quota.mjs once bird USB_SERIAL`. Substitute the real serial locally. Expect a daily percent, exact source and reset timestamp; compare manually against the actual app. If unsupported UI, stop rather than inventing an observation.
- Only on a dedicated unlocked device kept in the app: `cd ~/projects/aigit-gemini && node android-quota.mjs run bird USB_SERIAL --dedicated`. Every 15 minutes it backs out of the recognized usage screen, re-enters only an unambiguous clickable usage-navigation item, and reads the newly opened page. If the live app exposes no safe matching navigation item, it stops collecting (leaves last value stale). Check actual live screen labels and refresh behavior before LaunchAgent installation. It does not restart/launch apps or intercept another foreground app.
- Same commands with `pickle` in place of `bird` if native events are unavailable; open “나의 피클” first. One collector per USB device; concurrent navigation is refused. If a prior process was forcibly killed, verify its PID is no longer active before removing its android-quota lock file. Do not disable lock/security or enable network debugging.
- Personal phone used normally or kept locked will not provide continuous samples; use spare Android or wait for supported Bird web/API path. Revoke USB debugging authorization when not needed.
 
Run isolated tests: `node --test test/android-quota.test.mjs test/pickle-quota.test.mjs test/crown.test.mjs` (21 passed; fixtures only). Actual device layout and events have not been verified. AIGIT usage route excludes Dots only, not chat/presence/agent registry.
