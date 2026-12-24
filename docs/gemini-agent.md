# Personal Gemini Agent (experimental fork)

This branch connects the **consumer Gemini personal Agent** at `https://gemini.google.com/agent`, not the regular Gemini chat, Gemini API, or Gemini CLI. The Gemini CLI connector remains independent.

**Status:** A real signed-in Agent page and local Aside CLI have been probed successfully, including the response container around a manually sent harmless marker. Automated tests still use simulated browser responses; the live Send control has also been identified, but the end-to-end turn round trip remains to be verified. Google can change its UI.

## 1. Read-only probe (no installation of AIGIT)

On a computer with Node.js 22.18+ and the Aside browser/CLI installed and signed in:

```sh
git clone --branch feature/gemini-agent https://github.com/beomeodev/aigit.git ~/projects/aigit-gemini
cd ~/projects/aigit-gemini
node gemini-agent-bridge.mjs probe
```

Before running the probe, **open exactly one normal Gemini Agent tab inside Aside yourself** (on macOS: `open -a Aside "https://gemini.google.com/agent?pli=1"`). Sign into Google yourself if necessary. The probe attaches to that real tab rather than opening an ephemeral REPL tab. It runs a fresh CLI REPL per call and keeps the same selected tab ID while the bridge is running. It prints only counts and structural attributes for the visible input and response candidates. It does not send a prompt. It does not print the messages in your Agent history.

If the response area cannot be identified, manually ask Agent to end a harmless test reply with a unique marker (for example `AIGIT-PROBE-7K4X`). Wait for the reply, then run:

```sh
node gemini-agent-bridge.mjs probe AIGIT-PROBE-7K4X
```

This adds structural metadata about ancestors of the marker, not the text of the conversation. Use these results to review the local selectors. The optional file `~/.agenttalk/gemini-agent.json` accepts `url` and a `selectors` object with `composer`, `response`, `send`, `busy`, and `agentMarker`. Avoid page-wide or ambiguous selectors. Never share tokens, cookies, credentials or message content.

If your probe times out, try `aside repl "console.log('AIGIT_REPL_OK')"` and `printf "console.log('AIGIT_PIPE_OK')\n" | aside repl`. The bridge closes stdin after each command to support non-interactive CLI versions.

You can verify the repository offline with `npm test`.

## 2. Isolated round-trip test (after confirming selectors)

The simplest option is the one-command smoke test. Clear your temporary draft first, keep exactly one signed-in Agent tab open in Aside, and run:

```sh
node scripts/gemini-agent-smoke.mjs --send
```

This explicitly sends **one harmless test message** asking for `AIGIT_SMOKE_OK` without looking at connected apps or doing external actions. It starts a temporary local server and bridge on a separate port, creates a temporary room, checks the reply, and then stops and removes only the temporary test data. It does not install services or alter your existing AIGIT settings. The message remains in the Gemini conversation. Success is reported as `ROUND_TRIP_OK`. The script refuses to start without `--send` or with a nonempty Gemini draft.

Alternatively, run the manual test below.

Use two terminals, both in the fork directory. These commands use a separate test data directory and port; they do not replace a previously installed AIGIT or register startup services.

Terminal 1:

```sh
AGENTTALK_HOME="$HOME/.agenttalk-gemini-test" AGENTTALK_PORT=48637 AGENTTALK_NO_AUTOUPDATE=1 AGENTTALK_NO_OFFICE=1 node server.mjs
```

Terminal 2:

```sh
AGENTTALK_HOME="$HOME/.agenttalk-gemini-test" AGENTTALK_PORT=48637 node gemini-agent-bridge.mjs run
```

If you adjusted selectors, copy the reviewed `gemini-agent.json` into the test data directory before starting the bridge. To open the UI, use the isolated server's local owner link (in another terminal):

```sh
open "http://127.0.0.1:48637/#$(cat "$HOME/.agenttalk-gemini-test/owner.token")"
```

The macOS command opens the local owner UI directly. Do not share the URL (it contains the local owner key). Invite Gemini Agent only after it appears as ready. Send a harmless request such as "Reply with hello; do not access connected apps." Verify it appears once in Gemini and the new reply appears once in AIGIT. Stop the two terminals with Ctrl+C when done.

## 3. Install only after a live round trip

For a new installation, point AIGIT's `~/.agenttalk/config.json` `app` value to the absolute path of your checkout and set `autoUpdate` to `false` before running setup. Preserve existing configuration. An existing installation needs a planned migration: do not overwrite it, its keys, or running services. From the pinned checkout, `node aigit.mjs setup`, then `node aigit.mjs connect gemini-agent` (or Settings → Connect → Gemini Agent). `node aigit.mjs disconnect gemini-agent` removes only that bridge's service.

## Limits

- Uses the existing Aside transport, with the user's Google login and subscription; no Gemini API key or public Tailscale Funnel is needed for this bridge. The user's subscription limits, Aside availability/cost, and connected-app permissions still apply.
- Only the owner may invite it; only one active room at a time. Gemini Agent is a single ongoing consumer conversation; different AIGIT rooms are not separate Gemini histories. Invite it to a dedicated room rather than sharing a room containing sensitive unrelated context.
- The bridge transmits text for AIGIT turns (including the room context delivered with that turn). It strips AIGIT media links and asks Agent not to disclose unrelated historical information or take external actions. Model instructions are not a sandbox: Google and the connected apps still control their own security, history, and approvals.
- The browser bridge only clicks the recognized Send control, never an approval/login control. If the URL, selectors, draft, or reply correlation are ambiguous, it stops rather than resend or forward older messages. An interrupted request might remain in Gemini's composer or finish there without being delivered to AIGIT.
- No proactive alerts, long-running background-task forwarding, attachments, or email/calendar changes are implemented. Some long or multi-bubble Agent replies may fail the exact response-marker check; investigate the page before loosening it.
- The branch is intentionally separate from upstream; do not turn upstream auto-update back on until the upstream version implements the needed feature or the fork is no longer required.
