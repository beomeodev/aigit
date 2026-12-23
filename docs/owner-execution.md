# CROWN owner direct execution (F06 / F10 / F11 regression)
 
The bridge previously instructed Muse and Gemini Agent never to execute external actions,
even after the authenticated room owner confirmed a personal recurring research task.
Aside and legacy Dots Slack had similarly restrictive prompts; Pickle's native bridge
treated mixed room messages differently from owner-only requests.
 
The server now records the single intended recipient at owner send time. Only the newest
owner message, routed to one recipient, receives `ownerExecution: true`. CROWN virtual
group opinion fan-out, multi-recipient requests, old messages, other participants,
controller workflows and result reviews are not execution grants. Missing metadata is
read-only. Bridge prompts preserve role boundaries and require actual registration
evidence rather than accepting a promise as success. Provider login, payment and native
confirmation controls remain unchanged. Pickle native button/card context is preserved.
 
Routes: Muse, Gemini Agent, native Pickle, Aside, legacy Dots Slack use the shared scope
rules; Dots MCP obtains scope after successful event claim; Bird/web guests see the
latest addressed message marked on the guest page. CROWN's actual Pickle Slack route
already sends the owner's request, without an unconditional refusal instruction.
Codex and Antigravity retain their own CLI sandbox and approval policies.
 
## Verification
Run `npm test` and the owner-execution regression test. On an authorized operational
Mac, deploy the server and bridges together. Send a unique harmless personal recurring
research request in a single assistant room, confirm in that same room if asked, verify
the provider's actual job ID/list and schedule, and cancel the temporary test through
the provider's supported flow after owner approval. Repeat per provider that supports
scheduling. If a provider requires its own UI confirmation or cannot act, report that
constraint and do not auto-click or retry blindly. Verify group opinion does not create
a job. No real provider schedule is created by the isolated tests.
