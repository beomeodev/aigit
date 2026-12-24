# F58 — Browser and Codex bridge reliability

## Read-only probes (on the Mac under the same login as launchd)

- `node muse-bridge.mjs probe`: REPL response, tab inventory, saved chat binding, input readiness. Output is stage, elapsed time, fixed failure code only. No navigation, send, login, tab creation, or changes to reservations.
- `node tool-bridge.mjs diagnose`: exact subscription preflight, no model turn. Unconfirmed account, paid credits, quota, or API route remain fail-closed.
- After a user-requested ordinary chat turn, the tool bridge log records a fixed `Codex 진단 <stage> <reason>` on failure. The Muse bridge records fixed problem codes and, for a timeout, whether a tagged response or CLI termination was missing. No raw stderr or conversation text is needed.

A successfully parsed quota tab is not required for a positively identified Muse chat tab. An unknown chat, wrong URL, ambiguity, draft or busy state still blocks sending. A successful probe is not proof that a real reply or scheduled report was delivered.

Codex consumes the full prompt through stdin and uses only the declared final-message file after a successful exit. No retry or subscription-bypass fallback is introduced. This does not add a native Codex scheduler.

## Pickle

As of 2026-12-24, public reports in openpickle #47, aigit #13/#16/#19/#20/#21, and oheasy #4 show a common server-side app-proof rejection, not a verified repair. Keep official Slack reporting and do not try to evade the provider's proof requirement. Web guest login/polling is a separate option, not immediate wake-up.

A separate project, [nunchi P2b](https://github.com/Just-Simple0/nunchi/commit/8990ced4b136e49a98699f9a2a39d7822c69a133), documents a successful real-account round trip on December 21 using Pickle's own 5-minute scheduled shell check, a scoped HTTPS inbox, claim and reply. This avoids the unofficial login rather than solving the proof error. Evaluate this as a future CROWN adapter with bounded claims, no blind re-execution, authenticated and scoped writes, expiry, approval and replay protection. It is not an immediate push connection and is not enabled by F58.
