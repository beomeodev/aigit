# CROWN Collaboration Engine (personal fork)

A bounded local workflow scheduler over CROWN Core and existing AIGIT rooms. The chosen controller interprets the user's natural language and designs the workflow; CROWN executes a validated directed acyclic graph (DAG), not arbitrary instructions embedded in model replies. No independent routing LLM, new listener, or software dependency.

## Workflow example

A controller can create the following graph through its dedicated MCP, or an owner can save this JSON as a local file and create it from the terminal. These are placeholder harmless read/draft/review tasks; replace with a real explicitly authorized request.

```json
{
  "name": "Research and independent review",
  "parallel": 2,
  "steps": [
    {"id":"source_a","category":"research","text":"Find the first source. Summarize with citations.","agent":"auto"},
    {"id":"source_b","category":"research","text":"Find the second source. Summarize with citations.","agent":"auto"},
    {"id":"check","category":"review","text":"Compare the two findings and identify discrepancies.","after":["source_a","source_b"],"independent":true}
  ]
}
```

- Explicit `after` identifiers specify dependencies; no dependency means immediately eligible once the workflow starts. Each step has one assigned agent and one result. Circular, missing or duplicated dependencies fail validation before registration.
- `agent` is `auto` or a provider ID: gemini-agent, codex, antigravity, muse, pickle, dots, bird. Automatic routing uses the existing registry and fresh, non-exhausted quota. Different providers are used for initial parallel steps when available because the core reserves a provider per unresolved task. If `independent` is true, the step cannot use any direct dependency's provider; this defaults to true for review/code-review with dependencies. The engine does not judge correctness or decide whether a returned review is favorable. The controller and owner still interpret the result.
- Default parallelism 2, adjustable 1–3. Manual web guests are never silently selected; `manual:true` with an explicit provider permits placing a request in their dedicated room only when known quota and a route exist. They must visit the room to respond. Gemini Agent can reuse only a workflow's own idle, unmixed room; a pre-existing unrelated Gemini room is not reused. The owner may need to close/archive an old Gemini room before a new workflow. Rooms are retained for inspection, not automatically deleted.
- Follow-on steps receive only explicitly listed dependency results as quoted, untrusted data, not arbitrary conversation history. The result text is checked against its recorded hash; changed, deleted, or oversize input pauses rather than silently truncates. Each upstream result body is limited to 900 characters for handoff; prompts request that limit for non-leaf steps. The aggregate task must fit CROWN's 4,500-character limit. Leaf results can use the normal AIGIT reply capacity. This is an initial compact text-only workflow, not large-document exchange.
- Intermediate replies are marked `workflow-result` (not owner-approved), freeing that agent for a later step. All steps must return their tagged result for workflow final review. No model message is an approval. AIGIT native permissions are still required: read/draft-only prompts are not a hard sandbox against third-party agent behavior.

## Owner interface

After pulling and restarting AIGIT once, when idle:

```sh
node aigit.mjs crown workflow new ./workflow.json research-01
node aigit.mjs crown workflow list
# Substitute actual WF-ID shown by the create command:
node aigit.mjs crown workflow start WF-<id> --share-results
node aigit.mjs crown workflow show WF-<id>
node aigit.mjs crown show CROWN-<step-task-id>
node aigit.mjs crown workflow review WF-<id> accept
```

The stable request ID deduplicates creation (changed graph with same ID is rejected). New/plan does not send. Start is explicit permission for bounded dispatch and `--share-results` authorizes the defined result handoffs. The local scheduler checks running workflows approximately every 5 seconds; state survives restart. On server restart, a running workflow is **paused**, not silently restarted. To resume an eligible paused flow, issue start again with the handoff permission. Use `workflow pause` to prevent new dispatch and `workflow cancel` to stop tracking the workflow; these do not kill any already running external tasks. Cancel removes unsent task drafts from active tracking; in-flight records remain available in CROWN for the owner to inspect and resolve. Only the owner can mark final accepted/rejected.

## Controller MCP

Existing [dedicated controller MCP](crown-mcp.md) gains five tools:

- `crown_workflow_create`: validate/register a graph, request ID; no transmission.
- `crown_workflows`: list this controller's workflows and stages.
- `crown_workflow_status`: inspect one of its workflows; per-stage task IDs allow `crown_status` to read results.
- `crown_workflow_start`: start/resume only with delegated dispatch mode and explicit `share_results` boolean. The controller is expected to have a real user request; standing delegation does not prove individual human confirmation.
- `crown_workflow_pause`: stop new dispatch without claiming external cancellation.

Only the same controller can inspect its workflows. A plan-mode controller cannot start. Revoking/rotating the delegated credential or changing its mode stops future dispatch from controller-started flows; explicit reauthorization/resume is needed. Owner-started flows have owner authorization. The owner sees all workflows. A general AIGIT worker, guest, or room participant has no such control.

## Recovery and limits

- Persisted workflow and task IDs, scope and step mapping prevent duplicate registration; core task dispatch intent is authoritative and saved before delivery. The workflow scheduler never reissues a task with uncertain delivery. A workflow child task cannot be sent through the single-task dispatch API.
- Unknown or stale quota, busy routes, independence conflicts and the controller's 5-send/hour limit wait without a new model call until a valid target is available. A workflow runs for at most 60 minutes per start; waiting after that requires explicit resume. At most 8 steps, 3 dependencies per step, 3 running workflows and 3 unresolved in-flight workflow tasks globally. Maximum 100 stored workflows and 5 unfinished per scope. These are conservative starter limits, not estimates of token consumption. No automatic provider fallback after a send.
- A BLOCKED reply, an uncertain delivery, invalid upstream data or an unexpected error pauses new work. Independent in-flight steps can finish and their results remain visible. A late correlated reply can resolve a paused uncertain step; the owner/controller must explicitly resume. If a step remains blocked or the result is unusable, inspect it and create a new explicit corrected workflow rather than blindly retry a possibly executed task. No automatic semantic revision loop in this version.
- The workflow ledger is `~/.agenttalk/crown-workflows.json`, atomic replacement and mode 0600, separate from the core ledger and room history. Damage fails closed. The capability fingerprint is not returned through the API. Source text and tasks may contain sensitive information; only hand off content the user intends across agents. Existing separate Mac/account live acceptance checks remain deferred; isolated tests simulate worker replies and verify actual local server scheduling.

Next: Shared Memory, scoped file/artifact handoff, owner-approved external action controls and Telegram/natural-language client integration.
