# Gemini Agent integration (personal fork)

Goal: add the **consumer Gemini Agent** (the ongoing personal conversation), separately from Gemini CLI. Reuse AIGIT's local, owner-controlled room/turn protocol and the Aside browser already used by the Muse bridge. No Gemini API key, no public Funnel required for this bridge.

- [x] Pin and verify AIGIT v0.6.6 (`d55a8b1`); 86 baseline tests pass.
- [x] Check Google documentation: Agent is rolling out in South Korea; custom MCP is currently US-only. Use local UI bridge instead of assuming MCP entitlement.
- [x] Add an owner-only Gemini Agent entry, setup and browser transport.
- [x] Test turn routing, reply correlation, authorization, no duplicate sends and failure paths offline.
- [x] Resolve the reported 25-second REPL timeout by switching to stdin-EOF one-shot calls and pinning a normal, already-open Agent tab; add regression tests. Live retest pending.
- [x] Confirm the local Aside CLI works on the free plan and attaches to the real Agent page; identify its composer and model response container from a harmless marker probe.
- [x] Verify the live composer, six response hosts, and the enabled, uniquely matched Korean Send button with a harmless draft; no automated sending yet.
- [x] Add an isolated, explicitly opted-in one-command round-trip smoke test and verify its orchestration against a simulated Aside CLI.
- [ ] Confirm actual round trip, then install with the checkout pinned and auto-updates disabled.

Initial scope: one active AIGIT room, text-only, only a freshly correlated reply. Never forward existing personal history, unrelated proactive alerts, or automatic approval actions. Google Agent's single ongoing conversation is not room-isolated. No email, calendar, purchases or account actions are auto-approved. Long-running task delivery and notification consolidation are separate work.

References: https://support.google.com/gemini/answer/19051148 and https://support.google.com/gemini/answer/17209137

# Telegram owner interface (personal fork)

- [x] Existing AIGIT room API transport; separate bridge process; no new public listener.
- [x] One-time private pairing, exact numeric owner identity, restricted API allowlist, local token/state storage, explicit room subscription.
- [x] Room/agent selection and creation, owner text/mentions, new messages with sender labels, generic card alerts; no auto-approval or bulk history transfer.
- [x] Automated mock Bot API and isolated AIGIT/Gemini-seat round-trip test, including duplicate update and privacy guards.
- [ ] Live BotFather setup and real Telegram-to-AIGIT-to-Gemini round trip on user's Mac mini.
- [ ] Later: user-authorized attachments/voice, official usage queries, consolidated notification policies and routing.

# NAVER Bird web guest (personal fork)

- [x] Official Bird browser and website sign-in documented; no verified public Bird task API; no automation of NAVER services.
- [x] Add dedicated Bird web guest preset and localized setup hints.
- [x] Isolated Bird/Pickle auth, invited-room isolation, duplicate-request protection, owner-label and CROWN mock round-trip tests.
- [ ] User-authorized real Bird login and one harmless round trip.
- [ ] Evaluate optional periodic check, only if supported and needed; no event push claimed.

# CROWN Core P0 (personal fork)

- [x] Owner-only agent registry, distinguish available/waiting/manual/unverified paths, default role preferences.
- [x] Quota ledger (multi-window, source and freshness, no assumed reset), documented read-only Codex RPC reader and Antigravity local JSON inspection.
- [x] Deterministic recipient recommendation and explicit owner single-recipient dispatch, optional automatic choice of fresh-known ready target; no automatic retries or switching providers.
- [x] Durable task IDs, request/participant/result correlation, uncertain state and owner result review; no card or external action approval.
- [x] Terminal commands and owner-only local API; isolated integration tests and simulated CLI RPC tests.
- [ ] Real Mac CLI quota responses, actual CROWN-to-agent round trip; verify Antigravity JSON schema before normalizing.
- [ ] Telegram CROWN commands and natural-language intent mapping, notification consolidation and later approval workflows.
