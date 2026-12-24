# CROWN connection troubleshooting and acceptance

The Telegram bridge is already paired on the owner's Mac. The owner reported a real
Codex and Antigravity (AGY_OK) replies to Telegram, and earlier a real Gemini Agent/AIGIT smoke-test round trip.
These are separate from verifying the remaining providers.

## Apply the personal fork update (Mac only, when all rooms are idle)

```zsh
cd ~/projects/aigit-gemini
git pull --ff-only
AIGIT_PREFIX="$(node --input-type=module -e 'import {settings} from "./settings.mjs"; console.log(settings().servicePrefix || "com.aigit.")')"
launchctl kickstart -k "gui/$(id -u)/${AIGIT_PREFIX}server"
launchctl kickstart -k "gui/$(id -u)/${AIGIT_PREFIX}toolbridge-bridge"
launchctl kickstart -k "gui/$(id -u)/${AIGIT_PREFIX}muse-bridge"
launchctl kickstart -k "gui/$(id -u)/${AIGIT_PREFIX}gemini-agent-bridge"
launchctl kickstart -k "gui/$(id -u)/${AIGIT_PREFIX}telegram-bridge"
node aigit.mjs connections
```

No need to pair Telegram again or recreate its rooms. If a service is not registered,
use the appropriate existing `node aigit.mjs connect <name>` when idle after
checking its prerequisites. `connect antigravity` also ensures the headless tool
bridge is registered; avoid reconnecting MCP unnecessarily if the bridge already runs.
Wait briefly for heartbeats before sending `/connections` and `/agents` in Telegram.

- `/new N title` creates AND selects a separate room. `/add N` adds to the currently
  selected room. `/use roomID` switches the destination; other subscriptions remain.
- `/connections` is read-only. The diagnostic uses reported heartbeats and guest
  configuration, not a new browser or model call. It does not prove a live reply.
- `/usage` shows CROWN's stored quota observations and freshness, not a live
  request to each provider. Unknown and stale values are deliberately not estimated.
  Refresh Codex locally with `node aigit.mjs crown usage refresh codex`.
- Gemini Agent: keep exactly one normal logged-in Agent tab in Aside.
  Both browser bridges explicitly use the installed CLI's `--host local --account u0 --file -` flags.
  The account may be configured as `asideBrowser.account` in the local AIGIT config
  (e.g. an explicitly verified `u0:PROFILE_ID`); no account-switch command is run.
  When idle, a bridge whose pinned tab has disappeared may reattach to exactly
  one matching, validated, idle tab in the same selected profile. In-flight
  turns never change tabs or resend. If there is no normal browser window,
  the daemon reports its profile offline, or tabs are ambiguous, the bridge
  reports the specific readiness reason instead of opening another window.
  If needed, run `node gemini-agent-bridge.mjs probe` locally.
  Only one active AIGIT room at a time; reuse the existing room using `/use`.
- Muse: keep one logged-in, normal muse.ai tab open in Aside with no draft.
  Run `node muse-bridge.mjs status`; the service uses the same one-shot EOF
  REPL protocol as the Gemini bridge. If a pinned tab changes, idle health checks can reattach to a single verified replacement in the same profile; no pending turn is replayed.
  The old heartbeat only established that its process was alive; readiness
  now requires an actual usable composer. Use a new Muse-only test room after
  refreshing /agents and send `@뮤즈 다른 앱을 조회하지 말고 MUSE_OK만 답해 줘.`.
  Muse uses a separate side chat for each room, not the main personal chat.
  Do not resend an old pending turn: the bridge intentionally declines
  pre-restart or stale turns. It accepts uniquely marked completed replies
  and will not automatically retry uncertain sends.
  This repair is initially text-only: no attachments, image/widget forwarding,
  action-button automation, automatic personal-chat reuse, profile updates or
  unsolicited alerts. The existing selectors and Muse's ability to return the
  marker must be verified in the actual signed-in browser; automated tests use
  mocked browsers and an isolated real AIGIT server, not the actual account.

## Antigravity incoming dispatch

AIGIT's original Antigravity MCP connection enables Antigravity to call AIGIT;
the new tool bridge also advertises a native installed `agy` so AIGIT can call it.
After restarting the tool bridge, invite **Antigravity** from `/agents` and send
`@Antigravity 외부 앱이나 도구를 사용하지 말고 AGY_TEST_OK만 답해 줘.`
If authentication is required, open `agy` locally and finish its normal login.

The adapter invokes the documented one-shot CLI JSON mode, with a separate empty
temporary workspace, plan mode, sandbox, strict tool permissions, wildcard denies
for the documented file/web/command/MCP actions, slash command expansion disabled,
explicit no Google AI credit fallback, a bounded timeout and no automatic retry.
It does not edit the user's global Antigravity profile or resume other conversations.
The standard user's currently selected model is used; the live CLI version and
its actual permissions/settings behavior still require verification. This is an
initial text-only reply adapter, not a general autonomous coding or external
action executor. It is not a separate OS account/hard security boundary.

Official reference:
- https://antigravity.google/docs/cli/headless/
- https://antigravity.google/docs/cli/reference/
- https://antigravity.google/docs/permissions/

## Dots (and Bird/Pickle) web/MCP route

AIGIT already supports a dedicated **Dots (web)** guest preset with OAuth MCP.
No new scraping, credential extraction, or unsupported Dots endpoint is needed.
Its original Slack DM bridge is an alternative, not a prerequisite for web/MCP.

1. First verify `tailscale serve status`, `tailscale funnel status` and
   `node aigit.mjs web-check`. The latter reads the local ServeConfig only. It must
   show 443 free or the exact AIGIT guest route. The private chess service on
   9443 must remain tailnet-only and never be added to a public Funnel. The fork
   now refuses to replace an occupied/unknown 443 mapping and refuses to turn off
   unrelated 443/8443 routes. Do not concurrently change the Tailscale configuration.
2. Open the local AIGIT UI and its settings. Only if the owner chooses to expose
   the guest endpoint, enable Web access. It must target the guest-only port
   (normally 48630), never the owner port (48610). If already configured, leave
   the existing connection and guest credentials intact.
3. Add **Dots (web)**, generating its own guest credential if needed. The existing
   UI provides the MCP URL (normally the HTTPS guest address followed by /mcp).
   Use the actual Dots/ChatGPT custom MCP interface with OAuth if the account
   supports it. Enter the generated *guest* credential only in the authorization
   screen. Never send an account password, owner token, guest credential or code
   through Telegram/ChatGPT messages.
4. In Telegram, refresh `/agents`, create a new isolated test room with Dots only,
   and send a harmless owner request. Confirm that the actual Dots account can
   read only its invited room and reply once. If synchronous reply or event
   subscription is unavailable through the official UI, stop and report that
   limitation; do not bypass it. A configured guest can appear in the list before
   an actual authorized account has connected, so this is not proof of connectivity.
5. For Bird, follow [Bird guest setup](bird-web.md). Pickle remains pending account
   signup; do not enable or duplicate unrelated messaging/notification routes yet.

No public connection has been enabled by this code update. Real sign-in, consent,
public HTTPS choice, and a harmless device/account round trip remain owner-side steps.

Aside raw diagnostics are not relayed to Telegram. A parked window / disconnected profile is an Aside-side prerequisite; explicit target flags and safe reattachment cannot repair that browser state automatically. The installed CLI has been confirmed by the owner to support these flags; actual long-running two-bridge operation and possible interference remain to be tested.

## F41: subscription-only headless CLI guard

After updating the checkout, run the read-only checks from the repository root:

```sh
node tool-bridge.mjs subscription-check codex
node tool-bridge.mjs subscription-check antigravity
```

A successful check shows verified quota windows, not a model reply. A blocked check
does not launch a model or retry. Codex requires explicit included-usage permission,
an authenticated personal ChatGPT subscription and explicit zero paid/unlimited
credit eligibility in the reported buckets. Older or incomplete RPC responses
are deliberately rejected. In ChatGPT usage/billing, confirm auto-recharge is off
and no paid credits can be used before testing actual replies. There is no
documented per-turn Codex no-credit flag equivalent to Antigravity's
`useG1Credits:false`; a positive preflight alone does not guarantee the account
cannot change or be exhausted mid-turn elsewhere.

Antigravity requires Google OAuth and the four observed weekly/five-hour rows,
and explicitly disables additional AI credits in each headless turn. Unknown
formats and zero allowance block before model dispatch. No global account settings
are modified. These checks apply to the AIGIT headless tool bridge, not manual
or third-party invocations. Other CLI providers are unchanged.

## F40: Aside watchdog
The local AIGIT server samples both browser bridges every 10 seconds. It requires fresh completed probes, no active work, and transport errors on both bridges for at least 60 seconds; it then checks the macOS launchd GUI application labels twice. Only when no running Aside app/daemon is observed does it request `open -a Aside` (15-minute cooldown, maximum two requests per hour). It does not terminate or restart an existing process, open tabs, change authentication, or replay model requests. Stopped or stale bridges pause recovery. A persistent error with a running Aside process requires manual inspection. CROWN displays the latest 40 events; no raw browser details are exposed. A launch request is not proof of recovery; both fresh browser checks must succeed. The isolated experiment observed a spontaneous daemon replacement even with both bridges stopped, not evidence of bridge interference or an updater root cause.

### Managed Aside tab recovery (opt-in, macOS local u0)

The existing watchdog may now activate an already-running Aside app after its
usual two fresh transport failures, grace period, repeated observations and
persistent launch budget. It never kills the app. To enable managed tabs,
identify the four existing tabs using `node browser-quota.mjs list`, then
run once while the bridges are idle:

`node aside-tabs.mjs seed GEMINI_CHAT GEMINI_USAGE MUSE_CHAT MUSE_USAGE`

Use actual target IDs, not the placeholders. Both Muse tabs can have the same
URL, so the initial assignment must be explicit. The seed validates exact
routes in the selected local u0 profile. The bridges reconcile their own
roles while idle every minute, create only missing tabs using macOS
`open -a Aside URL`, and persist new IDs before retrying quota binding.
No prompts, authentication, tab closing, or process termination are performed.
A fresh successful quota reload and parser validation are required before
publishing new usage; failed readings preserve last known evidence. Failed
periodic readings retry after one minute; successful readings refresh at
15-minute intervals. Each provider allows at most four OS tab opens per hour,
including failed attempts and across service restarts.

Gemini can reattach a unique exact route after target IDs change. Muse stores
an opaque per-tab role tag in sessionStorage where supported; if restored
tabs retain it, changed IDs can be reattached. Unknown or duplicate roles
without sufficient evidence require owner review/re-seeding, not guessed
navigation. A signed-out profile, parked window that cannot be activated,
or changed/unrecognized page remains manual. This is automation for already
authenticated desktop sessions, not login automation. A logged-in macOS GUI
session must be available. To disable the feature stop the two bridges, move
the two `aside-managed-*.json` role files out of the AIGIT home, and restart
the bridges; existing quota bindings remain intact.

Local model/browser simulation tests do not prove the live macOS/Aside
interaction. Verify initial quota timestamps, deliberately close only a
dedicated settings tab while idle, observe restoration, then check a
whole-window/app closure and successful real replies before unattended use.

### Escalated recovery for a parked or missing Aside window

On opt-in managed macOS u0 installations, if both idle, fresh bridge probes
still report `aside_window` at least 90 seconds after the ordinary activation
request (with a fresh grace period and repeated observations), F40 can reserve
one graceful GUI restart per hour. It checks for active work again, requests
Aside's normal Apple Events quit, waits up to ten seconds for the GUI process
to exit, and invokes plain `open -a Aside` only after confirmed exit. It never
forces termination or clears authentication. Failure or denied permission is
reported, not bypassed. A restart request is not proof of actual recovery.
The owner confirmed that plain reopen after normal quit restores the two
chat pages without creating additional tabs; opening with a URL produced
a duplicate Gemini chat.

Both agents now mark managed roles with an opaque tab-local sessionStorage tag.
Unique known tags disambiguate Gemini duplicate routes without closing any
unknown tabs. For Muse, if the sole restored tab is untagged, the exact root
URL, a unique visible empty composer, and absence of dialogs or busy signals
are required before adopting it as chat; a tagged quota tab is never adopted
this way. Multiple unknown Muse tabs, drafts, and non-root untagged tabs
remain manual. The normal Muse bridge still verifies the room-specific thread
before sending. Automatic recovery from launchd requires permission for normal
Apple Events quit; a successful interactive terminal test does not establish
that the Node service has this permission.
