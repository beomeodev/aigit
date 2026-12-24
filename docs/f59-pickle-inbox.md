# F59 — Pickle Inbox pilot (opt-in, Slack stays on)

An independent durable inbox for the official Pickle scheduled shell. No OpenPickle session, app-proof emulation, Slack credential change, public AIGIT listener or provider API workaround. This pilot is intentionally **not selected by CROWN chat routing**; use the owner CLI to exercise the round trip before enabling a CROWN adapter. A successful mock HTTP test does not establish the actual Pickle environment supports shell, vault, HTTPS or scheduling.

## Owner pilot on Mac (same login as AIGIT)

- `node pickle-inbox.mjs init`: create private, distinct owner/worker secrets and persistent queue under ~/.agenttalk/pickle-inbox; never overwrites.
- `node pickle-inbox.mjs run`: foreground loopback listeners; owner port 48633, worker port 48632. Stop with Ctrl-C; no launchd registration or automatic network exposure.
- Expose **only** 48632 via a separately approved dedicated HTTPS reverse proxy / Funnel route; do not expose 48633, the AIGIT/CROWN ports, or file directories. Existing HTTPS routing should be checked before any changes. No unauthenticated routes, no redirects allowed by client. This feature does not configure Funnel.
- `node pickle-inbox.mjs worker-key`: displays only worker credential locally. Store privately in the Pickle vault; never post it to a chat, Git, shell argument, or report. Do not share the local owner credential. Set ~/.crown-pickle-inbox.json on the Pickle-side execution environment, mode 0600, with fields url (approved HTTPS base URL) and token (worker credential). Copy scripts/pickle-inbox-worker.py into the Pickle vault using its official file/shell facilities. Python 3 availability must be checked.
- Schedule official Pickle automation every 5 minutes: run helper with claim. If job=null stop. A claim is single use; do not retry a lost claim or execute old jobs again. Process the exact owner-provided job only, no additional work; external actions remain subject to user/service approval. Send the exact id/claim/answer JSON through stdin to helper reply. Never put the claim or tokens in chat/report. If reply is lost, resend identical reply only (never re-execute). Existing operational schedules and Slack reporting remain unchanged.
- First job is a harmless echo only: `printf '%s' 'F59-PICKLE-INBOX-VERIFY: reply with F59-PICKLE-INBOX-OK only. Do not use other tools, change reservations, or execute external actions.' | node pickle-inbox.mjs enqueue`. Save returned id; use `node pickle-inbox.mjs result ID` after next poll. A 200/queued result is not actual completion.
- `node pickle-inbox.mjs status`: metadata only. `cancel ID` cancels only unclaimed pending jobs. Expired claimed jobs become uncertain: no automatic requeue, blocks later claims. Owner can `abandon ID` only after reviewing uncertainty; this releases queue without claiming external cancellation. Never abandon an unknown external side effect without checking.
- Retain Slack until independently verified live request/reply, then implement explicit CROWN selection and correlated receipt handling. No automatic cross-transport fallback; otherwise a side effect can execute twice. No automatic scheduler or deletion of real work.

## Verification

Local tests cover durable restart, one claim, exact idempotent result, conflict, expiry, no requeue, pending cancellation, credential segregation and worker allowlist over real loopback HTTP. CROWN UI, management approval and live Pickle scheduler tests are not covered by this pilot.
