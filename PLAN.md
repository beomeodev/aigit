# Gemini Agent integration (personal fork)

Goal: add the **consumer Gemini Agent** (the ongoing personal conversation), separately from Gemini CLI. Reuse AIGIT's local, owner-controlled room/turn protocol and the Aside browser already used by the Muse bridge. No Gemini API key, no public Funnel required for this bridge.

- [x] Pin and verify AIGIT v0.6.6 (`d55a8b1`); 86 baseline tests pass.
- [x] Check Google documentation: Agent is rolling out in South Korea; custom MCP is currently US-only. Use local UI bridge instead of assuming MCP entitlement.
- [x] Add an owner-only Gemini Agent entry, setup and browser transport.
- [x] Test turn routing, reply correlation, authorization, no duplicate sends and failure paths offline.
- [x] Resolve the reported 25-second REPL timeout by switching to stdin-EOF one-shot calls and pinning a normal, already-open Agent tab; add regression tests. Live retest passed (see consolidated checklist).
- [x] Confirm the local Aside CLI works on the free plan and attaches to the real Agent page; identify its composer and model response container from a harmless marker probe.
- [x] Verify the live composer, six response hosts, and the enabled, uniquely matched Korean Send button with a harmless draft; smoke test subsequently passed.
- [x] Add an isolated, explicitly opted-in one-command round-trip smoke test and verify its orchestration against a simulated Aside CLI.
- [x] Owner reported ROUND_TRIP_OK from the actual Gemini Agent and real pinned checkout installation. Recheck after further changes in the checklist below.

Initial scope: one active AIGIT room, text-only, only a freshly correlated reply. Never forward existing personal history, unrelated proactive alerts, or automatic approval actions. Google Agent's single ongoing conversation is not room-isolated. No email, calendar, purchases or account actions are auto-approved. Long-running task delivery and notification consolidation are separate work.

References: https://support.google.com/gemini/answer/19051148 and https://support.google.com/gemini/answer/17209137

# Telegram owner interface (personal fork)

- [x] Existing AIGIT room API transport; separate bridge process; no new public listener.
- [x] One-time private pairing, exact numeric owner identity, restricted API allowlist, local token/state storage, explicit room subscription.
- [x] Room/agent selection and creation, owner text/mentions, new messages with sender labels, generic card alerts; no auto-approval or bulk history transfer.
- [x] Automated mock Bot API and isolated AIGIT/Gemini-seat round-trip test, including duplicate update and privacy guards.
- Live acceptance: see consolidated checklist below.
- [ ] Later: user-authorized attachments/voice, official usage queries, consolidated notification policies and routing.

# NAVER Bird web guest (personal fork)

- [x] Official Bird browser and website sign-in documented; no verified public Bird task API; no automation of NAVER services.
- [x] Add dedicated Bird web guest preset and localized setup hints.
- [x] Isolated Bird/Pickle auth, invited-room isolation, duplicate-request protection, owner-label and CROWN mock round-trip tests.
- Live acceptance: see consolidated checklist below.
- [ ] Evaluate optional periodic check, only if supported and needed; no event push claimed.

# CROWN Core P0 (personal fork)

- [x] Owner-only agent registry, distinguish available/waiting/manual/unverified paths, default role preferences.
- [x] Quota ledger (multi-window, source and freshness, no assumed reset), documented read-only Codex RPC reader and Antigravity local JSON inspection.
- [x] Deterministic recipient recommendation and explicit owner single-recipient dispatch, optional automatic choice of fresh-known ready target; no automatic retries or switching providers.
- [x] Durable task IDs, request/participant/result correlation, uncertain state and owner result review; no card or external action approval.
- [x] Terminal commands and owner-only local API; isolated integration tests and simulated CLI RPC tests.
- Live acceptance: see consolidated checklist below.
- [ ] Telegram CROWN commands and natural-language intent mapping, notification consolidation and later approval workflows.

# Consolidated live acceptance — run together when the Mac is available

Do not interrupt development waiting for device access. The checked items below reflect owner-reported real setup, not merely simulated tests. Do not re-run destructive or account-changing actions. Run the unchecked items in order on the user's Mac, after all pending changes have been pulled.

Already verified by the owner:
- [x] Fork checkout installed on Jang-server; AIGIT server registered for automatic startup.
- [x] Aside REPL and authenticated Gemini Agent single-tab browser connection.
- [x] Gemini Agent real isolated AIGIT smoke test: ROUND_TRIP_OK.
- [x] Codex MCP attached; Antigravity CLI 1.6.1 MCP attached; obsolete Gemini CLI removed.
- [x] Bird installed and registered; Bird feature revision pulled and server restarted.
- [x] Chess service moved to private tailnet port 9443, leaving default HTTPS port available. No public exposure of owner API intended.

Pending grouped device/account checks:
- [ ] Pull the latest feature branch, restart AIGIT when idle, check status, confirm the pinned local checkout and disabled upstream auto-update.
- [ ] Reconfirm Gemini Agent is visible and answer one harmless request after CROWN changes; avoid duplicate live tabs/rooms.
- [ ] Query Codex via `crown usage refresh codex`; compare windows against official account usage. Inspect Antigravity via `crown usage inspect antigravity`; validate its actual JSON shape before writing an importer. Never send raw account data or secrets to another agent.
- [x] Owner reported Antigravity real Telegram reply (AGY_OK).
- [ ] Verify CROWN registry shows actual dispatch routes versus connected MCP-only clients; CLI permission behavior still needs separate verification.
- [ ] Run a CROWN draft → plan (no send) → explicit dispatch → tagged response → result review; confirm saved state after restart. Try a known-exhausted and unknown-quota case without sending a real extra job.
- [ ] Select a trusted total controller and register the dedicated CROWN stdio MCP only in its isolated client/profile. Verify plan-mode calls, scoped visibility, permission change/revocation, official Codex refresh, and one harmless delegated dispatch after enabling dispatch mode. Do not register in shared worker CLI profiles.
- [ ] Collaboration: two real connected agents with fresh quota, harmless parallel/serial workflow, explicit result sharing, independent review, visible status and final owner review. Pause/restart/revoke to verify no new dispatch until reauthorized. Test unknown quota and blocked workflow without executing extra jobs.
- [x] Owner paired CROWN Telegram bot and reported /agents, /new, room selection, and real Codex reply to Telegram.
- [ ] Live verify /connections, /usage, multi-room selection, no replay/duplicates, and remaining agents. Do not paste token or pairing code into chat.
- [ ] Verify guest-only Tailscale HTTPS/Funnel separation from the private chess service and owner AIGIT port before enabling any web guests. Do not expose the owner port.
- [ ] Bird: dedicated web guest login, invited-room isolation, one BIRD-01/BIRD_OK response from the actual Bird app. No automated periodic checking unless native support is confirmed.
- [ ] Dots: check actual account's custom MCP availability and dedicated guest configuration; test only an authorized minimal round trip. No browser extraction or unsupported endpoint.
- [ ] Muse: configure supported local connection and verify one harmless round trip.
- [ ] Pickle: finish account setup when the owner is ready, configure supported connector/guest, test harmless response and original approval UI.
- [ ] After notification integration is built: verify one canonical alert per event via Telegram, distinguish separate messages/events, ensure high-priority alerts aren't suppressed, then optionally disable redundant notifications in original apps.

# CROWN Controller MCP (personal fork)

- [x] Dedicated disabled-by-default local stdio MCP; do not extend general worker AIGIT privileges.
- [x] Separate rotatable controller capability, plan/dispatch modes, own-task scope, strict schemas and bounded dispatch.
- [x] Eight tools: agent/usage queries, official Codex refresh, tasks/status, create/plan/assign.
- [x] Stable request ID deduplication, owner-only result review and no unknown quota override, unrelated room reuse prohibited.
- [x] Isolated real AIGIT server and stdio client tests, scope and revocation checks, fake provider round trip.
- Live acceptance: see consolidated checklist above.
- [x] Collaboration Engine implemented (details below).
- [ ] Later: Shared Memory, owner-approved external action policies, Telegram natural-language controller transport.

# CROWN Collaboration Engine (personal fork)

- [x] Validated bounded workflow DAG, parallel roots, sequential dependencies and distinct-provider review.
- [x] Explicit start and result-sharing permission, task and workflow scope, quoted verified handoff with length/hash checks.
- [x] Durable scheduler/dispatch intent, quota and concurrency bounds, pause on blocked/uncertain/revoked/restart, no implicit retry.
- [x] Owner workflow CLI and five controller MCP workflow tools. Owner-only final review; no external action approvals.
- [x] Isolated actual AIGIT server with simulated Gemini/Codex results, dependency, concurrency, scope, recovery and quota tests.
- Live acceptance: see consolidated checklist above.
- [ ] Next: Shared Memory and bounded artifact handoff, then approval policy and integrated controller transport.

# Deferred — notification inbox P1 (after all agent connections; not started)

- [ ] Generic local owner-controlled event envelope: source, stable source event ID, event type, timestamp, importance, summary, canonical resource ID when available.
- [ ] Exact duplicate detection and cross-source consolidation only on reliable common identifiers; ambiguous similarities must not silently suppress alerts. Preserve event provenance and count.
- [ ] Priority rules, digest queue, delivery state and explicit owner-only settings. Never auto-approve requests or actions in cards.
- [ ] Connect actual supported incoming event routes incrementally. AIGIT room replies and unrelated proactive provider notifications are distinct; do not scrape native notifications or assume every agent can push to AIGIT. Prefer a single authorized source for Gmail/Calendar events rather than asking every agent to monitor them.
- [ ] Simulated duplicate/restart/error/privacy regression tests before real Telegram delivery or provider notification changes.

# CROWN live connection follow-up

- [x] Add Antigravity native CLI headless reply route (strict text-only permissions, no credit fallback, bounded timeout and JSON validation). Reuse the existing tool-bridge service and CROWN provider registry.
- [x] Add safe owner-only connection diagnosis: Gemini tab/REPL/heartbeat, Antigravity tool heartbeat, Muse heartbeat and Dots web/Slack configuration. Add Telegram /connections and terminal connections.
- [x] Improve Telegram wrong-room rejection, current room instructions and web guest labels. Add read-only /usage for saved quota observations; unknown/stale values stay unknown.
- [x] Add read-only Tailscale web-check and fail-closed protection of occupied HTTPS 443/8443 routes for Dots/Bird/Pickle web guest setup. No automatic public exposure.
- [x] Record exact Mac update and remaining live steps in docs/crown-connections.md.
- [ ] Real device retest after pull/restart: verify Antigravity invitation and reply (documented CLI flags and permissions on installed version), Gemini readiness reason, Muse selected-room reply, Dots authorized MCP OAuth and guest isolation. No permissions or paid credit changes on actual accounts without explicit owner action.

# Muse / Gemini reconnect follow-up

- [x] Owner reported restored Aside tabs changed Gemini's pinned target; refresh by restarting the Gemini bridge with exactly one logged-in Agent tab. Distinguish stale peer HTTP 400 from the existing-room HTTP 409.
- [x] Repair Muse long-lived REPL compatibility via one-shot EOF calls, strict existing-tab pinning, readiness checks, room-specific side threads and no automatic replay. Mock browser and isolated real server tests. Text only for this phase; attachments, cards, automatic actions and unsolicited notifications not enabled.
- [ ] Owner-side: pull/restart when idle, verify current Muse DOM and one harmless MUSE_OK round trip in a fresh room, and Gemini invitation/reply after restart. No real account test performed by the development environment.

- [x] Recurring Aside profile/window error: owner verified CLI supports explicit local host, account and stdin file options. Both bridges now pin local/u0 by default (optional explicit profile), classify parked window/profile disconnect safely, and reattach only during idle health checks to one verified replacement tab. Preserve original pinned tab when duplicate tabs exist; never rebind or resend in-flight turns.
- [ ] Real device: confirm explicit local/u0 tab list, both live routes and stability over time; isolate cross-bridge interference if it recurs. No automatic repair of a parked or disconnected browser profile.

# CROWN Pickle Slack report inbox (2026-12-19)

- [x] Owner verified Pickle's official Slack connector can read/write and deliver a scheduled report after five minutes; same-user attribution observed in Slack.
- [x] Bird web guest round trip owner verified; per-publication approval cannot be made persistent according to owner test. Keep manual, no approval bypass.
- [x] Add opt-in Slack Socket Mode report-only bridge, one private workspace/channel/user binding, explicit report prefix, local queue, persisted deduplication, reconnection/status and owner-only isolated report room.
- [x] Add manual Slack request publication (no guarantee of Pickle waking up) and bounded explicit history recovery. No automated external actions, user-token access or extra public ports.
- [x] Tests: envelope validation, private channel, durable queue, actual isolated AIGIT server, mock Telegram delivery, no other agents/guest access, restart deduplication.
- [ ] Live acceptance: install dedicated Slack app in private test channel, configure locally, subscribe report room in Telegram, send one harmless Pickle report and check real end-to-end delivery. Verify reconnection after Mac sleep/restart. Use native Pickle scheduling; revisit native login failures later.
- [ ] Next: consolidate role ownership by calendar/mail/report topic and design independent CROWN dashboard with inbox/tasks/approvals, with Telegram/Slack as optional adapters.

- [x] Live Slack Socket Mode online (owner confirmed); actual Pickle posted a literal dollar-prefixed report with escaped newline, previously rejected. Accept anchored marker variants with tests; end-to-end real relay must be retested after updating both bridge and server.

# F41 — subscription-only CLI execution (CROWN)

- [x] Guard AIGIT's native Codex and Antigravity reply paths immediately before every model call, including queued turns. Use the same restricted environment during probes and execution; do not pass API keys or provider-routing environment overrides.
- [x] Codex: pin official ChatGPT authentication and OpenAI provider, verify login, personal account via read-only RPC, explicit included-usage allowance, all quota windows, and explicit absence of paid/unlimited credits. Missing fields or different account types block execution; no purchases, login changes, reset or retry.
- [x] Antigravity: require Google OAuth and all four quota rows observed on owner's installed CLI. Keep per-call `useG1Credits:false`; block unknown formats or exhausted windows.
- [x] Read-only local `node tool-bridge.mjs subscription-check codex` and `node tool-bridge.mjs subscription-check antigravity`. Mock subprocess and regression tests.
- [ ] Owner live check: verify Codex credits and auto top-up disabled in account usage/billing; run both no-turn checks after update, then one explicit harmless reply per provider only if checks pass. If Codex reports unknown credit details, inspect the actual sanitized protocol shape before considering any policy change.
- [ ] Extend quota UI with verified observations and distinguish authenticated, blocked, exhausted and unverified routes, without reading account secrets or treating old percentages as live.

Scope: AIGIT headless tool bridge only. External/manual CLI invocations, Orca sessions, and other providers are not guarded by this change. Account-level billing switches and concurrent provider usage are outside this process's control.

# F40 — Aside connection recovery (CROWN)
- [x] Observe fresh, idle Muse and Gemini browser probes; wait at least 60 seconds for natural reconnection.
- [x] When both show transport failure and two launchd checks show no running Aside application/daemon, request only `open -a Aside`; persist bounded recovery history and enforce 15-minute cooldown / at most two attempts per hour. No kill, tab creation, login change, or model replay.
- [ ] Mac mini deployment and actual reconnection observation. A stopped bridge or active work pauses automatic recovery. Persistent running-browser/profile failure is manual.

# F43 phase 2 — Korean mobile accounts
- [x] Pickle existing native bridge usage events: consume only valid daily allowance/remaining/reset, independently store owner-only passive observations. No new provider endpoint or model call.
- [ ] Mac native Pickle bridge real usage event and account match verification; Slack-only reports do not provide quota.
- [x] CROWN mobile input design: Pickle and Bird Korean daily 04:00 KST reset, actual used percentage and optional coupon count, no automatic coupon consumption.
- [ ] Bird automatic acquisition pending supported read-only account path; Gemini/Muse pending live usage screens. Claude Code deferred (not subscribed).

# F43 phase 3 — browser usage (Gemini/Muse)
- [x] Explicitly bound separate settings tab, read-only localized screenshot parser and deduplicated observations. No automatic tab opening, model calls, or navigation. Unchanged screen does not refresh the observation timestamp.
- [ ] Verify actual Aside settings DOM, account identity and reset behavior on Mac; bind with `node browser-quota.mjs list` and `node browser-quota.mjs bind <provider> <targetId>`. Rebind after tab ID changes. Until verified, use CROWN manual observations.
