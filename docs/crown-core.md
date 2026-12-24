# CROWN Core — P0 (personal fork)

CROWN = Coordinated Resource Orchestration & Workflow Network. AIGIT remains the message/transport layer. The CROWN coordinator runs inside the existing owner-only local server, has no new listener or cloud LLM, and makes no model call to choose a recipient. Existing rooms and integrations are unchanged unless an owner explicitly issues a CROWN command. No separate daemon or dependency.

## Installation / local terminal

After updating the feature branch, restart the AIGIT server when idle (same version string as upstream; no automatic restart on a git pull).

```sh
cd ~/projects/aigit-gemini
git pull --ff-only
AIGIT_PREFIX="$(node --input-type=module -e 'import {settings} from "./settings.mjs"; console.log(settings().servicePrefix || "com.aigit.")')"
launchctl kickstart -k "gui/$(id -u)/${AIGIT_PREFIX}server"
node aigit.mjs crown agents
node aigit.mjs crown usage
```

### Real quota observations

```sh
node aigit.mjs crown usage refresh codex
node aigit.mjs crown usage inspect antigravity
```

* Codex uses the documented stdio app-server `account/rateLimits/read` command after the initialization handshake. No thread/turn, account changes, login, reset, or purchase methods. The CLI may require an authenticated local account; only metered windows and normalized quota information are retained, not credentials/account identifiers. The owner initiates every refresh. This personal setup groups Codex under `openai-chat-codex` (do not sum it with another ChatGPT allowance). It is Codex metering, not a separate measure of ChatGPT conversational usage; distinct metered buckets are shown separately and the minimum known remaining percentage is a conservative routing heuristic, not an estimate of remaining tokens.
* Antigravity CLI officially provides `agy usage --json`. The inspect command invokes only that read and prints the JSON locally. Its real output shape is not yet validated; it is deliberately **not** parsed into routing quotas. Do not share raw output if it contains account details. 
* Other providers have no verified direct usage reader in this branch. Owner-entered observations can be recorded, e.g. `node aigit.mjs crown quota-set bird daily 70` (only use actual measured values; this is an example, not an estimate). Optional reset timestamp: ISO date/time with offset, e.g. `2026-12-20T04:00:00+09:00`. `quota-set` updates a named window; multiple periods are retained. The timestamp is the time the observation was entered, not necessarily the provider's observation time. Enter current data only. A manual observation is not verified provider telemetry.
* Data ages out after 30 minutes or the reported reset, whichever comes first; no assumed replenishment. Any fresh exhausted/denied window blocks dispatch. Unknown or stale data requires an explicit manual recipient and `--allow-unknown`. Automatic recipient selection requires fresh known remaining quota and an automatic delivery route. Percentages are neither cross-provider token counts nor prices. Actual charge limits remain with the providers.

Official docs: https://learn.chatgpt.com/docs/app-server ; https://antigravity.google/docs/cli/commands/usage/

### Create, choose, dispatch, review

```sh
node aigit.mjs crown new research '다른 서비스에 접속하지 말고 CROWN 연결 테스트 결과만 답해 줘.'
# Substitute IDs from output. Plan has no send side effect.
node aigit.mjs crown plan CROWN-<id>
node aigit.mjs crown dispatch CROWN-<id> <target-id> --allow-unknown
# OR, where fresh usage is available, select one recipient automatically:
node aigit.mjs crown dispatch CROWN-<id> auto
node aigit.mjs crown tasks
node aigit.mjs crown show CROWN-<id>
node aigit.mjs crown review CROWN-<id> accept
```

Supported task categories: `research`, `draft`, `review`, `code-review`, `general`. Categories are explicitly set by the owner, not inferred from natural language. Default role preferences are starter policy, not measured model quality. Existing AIGIT peer discovery determines routes, and not all installed MCP clients offer an externally wakeable session. Web guests are listed as manual (no real online heartbeat or automatic notification); explicit dispatch places their request into the invited guest room and they must visit it. Antigravity MCP connection alone is not a dispatch endpoint; an existing eligible Orca session may be discovered. Aside is transport infrastructure, not itself a CROWN decision target.

A new dedicated single-recipient owner room is the default. Only a currently idle, single-participant owner room may be explicitly reused via `--room <room-id>`; Gemini Agent requires this if already present in an active room. Do not reuse a room containing unrelated confidential history; a consumer agent's own conversation may retain previous context regardless of AIGIT room separation. Automatic dispatch will not choose an unknown-quota or manual web target, or an occupied Gemini Agent without explicitly selecting its eligible room. Another unresolved CROWN task for the same provider prevents dispatch. No automatic provider fallback or duplicate sends. If dispatch confirmation is uncertain, inspect the original room; do not blindly recreate a request.

Tasks move from draft → dispatching → awaiting-reply → awaiting-review → completed/rejected. An assigned participant's exact task-ID `RESULT` or `BLOCKED` first line from the same room after the request is required. An unrelated new owner message before an answer invalidates correlation. Pending cards, errors, missing room, and prolonged non-response are reported as blocked or uncertain; no automatic approval or retry. The owner must inspect result and mark accepted/rejected. `cancel` closes tracking only, not a remote task execution. The task ledger is `~/.agenttalk/crown.json` (0600, atomic file replacement), independent of chat logs; responses remain in the AIGIT room. A damaged ledger fails closed. No secrets belong in task text. Only 1,000 tasks and 50 windows per quota group in this small version.

## Scope and safety

The CROWN HTTP endpoint uses only the local AIGIT owner authentication; plugin, participant, and public guest credentials cannot access it. No guest has access to the task ledger or quotas. Only an explicit owner dispatch sends the task to a single selected agent. The CROWN prompt restricts tasks to reading/analysis/drafts, not sending email, scheduling, file modification, deployment, payment or deletion. This is a prompt constraint, not a hard sandbox for third-party services: their native permissions/approval protections are still required. Reviewing a result never authorizes a third-party action. If an agent fails to follow the output protocol, CROWN does not guess that the job is completed. Task status is reconciled on CROWN API calls rather than a background polling daemon.

[Collaboration Engine](crown-collaboration.md) supports bounded serial/parallel tasks, explicit result handoffs and independent review steps. Telegram natural-language input, audio, proactive notifications, semantic automatic revision loops, background quota refresh, actual Antigravity schema normalization and advanced resource optimization are future work. Existing Telegram bridge is unchanged; room messages can still be manually subscribed to. Live tests on the owner's Mac and accounts remain necessary. Automated tests use an isolated local AIGIT server and simulated agent/CLI replies; they do not send any real provider request.
