# CROWN dedicated controller MCP (personal fork)

The controller is a user-selected, trusted AI agent. It interprets natural-language user instructions; CROWN coordinates resources and task records. No separate model/API subscription for natural-language parsing is required. This is a **separate local stdio MCP server**, not a tool added to the general AIGIT MCP exposed to worker agents. No new listener or public endpoint.

## Local setup (when the Mac is available)

Pull the feature branch and restart the AIGIT server when idle, as in [CROWN Core](crown-core.md). Choose the actual controller agent before enabling its MCP configuration. The control capability is disabled by default.

```sh
cd ~/projects/aigit-gemini
node aigit.mjs crown controller enable plan
node aigit.mjs crown controller status
```

`plan` allows agent/quota/task queries, a rate-limited official Codex quota refresh, and registering/planning tasks, but cannot dispatch. The normal owner CLI can dispatch a planned task. If you explicitly trust the designated controller to send routine tasks without a separate manual dispatch for every request, switch to delegated `dispatch` mode:

```sh
node aigit.mjs crown controller enable dispatch
```

Changing modes rotates the controller key, so restart the controller's MCP session afterwards. The existing controller task scope is preserved while changing mode. Use `node aigit.mjs crown controller disable` to revoke the credential; enabling again after disable creates a new scope and cannot read the prior controller's task contents. The owner retains access through the normal CROWN CLI. Commands do not print the credential.

Register **only in the selected controller's local MCP configuration**. Generic stdio configuration (adapt executable/path to your chosen client):

```json
{
  "mcpServers": {
    "crown": {
      "command": "/opt/homebrew/bin/node",
      "args": ["/Users/jang/projects/aigit-gemini/crown-mcp.mjs"]
    }
  }
}
```

The controller client type has not been chosen yet. If a CLI is also used for AIGIT worker execution, do NOT register CROWN globally in that shared CLI profile: use a separate controller-specific profile/configuration. The existing `aigit` MCP is left unchanged. A local stdio MCP is not a direct connection to cloud-only Muse, Dots, Pickle, or Gemini Agent; a remote controller would require a separately designed authorized gateway, not exposing the owner API or reusing public room guest permissions.

## Tool surface

| Tool | Function |
| --- | --- |
| `crown_agents` | Discover actual available routes, roles and quota status; configured web guests are manual |
| `crown_usage` | Stored quota windows, freshness, remaining percentage, source |
| `crown_refresh_usage` | Official Codex read-only RPC; five-minute cooldown, no model call or account modification |
| `crown_tasks` | Latest 50 tasks registered by this controller (total count included) |
| `crown_status` | A specific controller-created task, including correlated response and history |
| `crown_create` | Register an explicitly requested read/draft/review task; candidate recommendation, no send |
| `crown_plan` | Re-evaluate available routes and fresh quota for that task, no send |
| `crown_assign` | Dispatch an existing task to a single chosen target or `auto`; requires delegated dispatch mode |

The task registration requires a caller-supplied stable `request_id`; retrying the same ID, category, and text returns the existing task. A reused ID with different content is rejected. No generic shell, filesystem, room-reading, configuration, quota modification, card approval, result approval, or cancellation tool is exposed. The MCP client uses the legacy newline JSON-RPC lifecycle supported by 2024-11-05 through 2025-11-25 clients. The actual selected client's compatibility must be checked on the Mac.

Example conceptual flow: interpret user request → `crown_create` → inspect recommendations / quota → `crown_assign` (if authorized) → later `crown_status`. Multi-agent workflows are now available through the five additional tools described in [Collaboration Engine](crown-collaboration.md). The owner can see and verify the results with `crown tasks`, `crown show`, and `crown review`.

## Scope and safeguards

- Controller uses its own random credential in `~/.agenttalk/crown-controller.json` (0600), never the AIGIT owner or plugin token. The server authenticates each request and only accepts this API at the local loopback owner address. The public guest listener and ordinary AIGIT MCP cannot call it. Changing permissions revokes already-running clients; a new stdio session must be started. A local same-user process with unrestricted filesystem access can still read local credentials — this is an API capability boundary, not a malicious local-process sandbox.
- Only the controller's own task content/result is visible. No unrelated owner room history, guest passwords, raw account data, or payment/approval cards are directly exposed. Task text and agent replies can still contain sensitive information; they are not automatically safe to forward elsewhere. A reused room must have been created for this controller and contain only its own CROWN owner requests; adding unrelated owner messages makes it ineligible. If Gemini Agent already occupies another room, the owner must handle that room explicitly.
- `dispatch` is a standing delegation for routine read-only/draft/review work, not proof of a particular human confirmation. An agent is instructed to invoke it only in response to the user's explicit request. No unknown/stale quota override; no exhausted route, automatic retry, or automatic fallback. At most 5 dispatch intents per rolling hour and 20 unfinished tasks per controller scope (conservative starter policy; owner terminal is unaffected). The core's existing per-provider unresolved task lock still applies.
- Task prompts explicitly state that controller delegation is not owner approval of external actions. The owner's review/approval remains required; prompts are not a hard sandbox for third-party agents. Do not give an untrusted controller local shell access or broad AIGIT privileges; keep native provider approval protections. No emails, scheduling, purchases, deletion or deployment triggered by CROWN's permission system.
- `crown_refresh_usage` reuses the existing official local Codex reader. The old result is replaced only with a verified normalized reply; a failed refresh cannot fabricate quota. The cooldown is in server memory and resets if the server restarts. Antigravity JSON normalization and other provider quota readers remain pending.
- Current tests use an isolated AIGIT server, a simulated Gemini seat and fake local Codex RPC. No live provider calls, no live controller selection or client configuration. All real checks are deferred to the consolidated PLAN checklist.
