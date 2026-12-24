# Telegram personal control bridge (experimental personal fork)

This is an **owner-side, text-only MVP**. Telegram connects only to local AIGIT, not to the individual agent providers. Existing and future AIGIT participants use the same room protocol. No additional model/API key and no inbound ports, public URL, Funnel or Aside are required by this bridge. It uses the official Telegram Bot API HTTPS long polling; rate limits are respected and existing webhooks are not modified.

## Setup on the host (macOS / zsh)

1. In Telegram, open the official @BotFather and run `/newbot`. Create a dedicated bot that you do not share, and do not add it to groups. Keep the token private. No ChatGPT/OpenAI API key is needed.
2. On the AIGIT Mac, from the pinned fork checkout, verify `autoUpdate: false` in `~/.agenttalk/config.json`. Update the fork with `git pull --ff-only` only when no work is running. AIGIT upstream's automatic replacement mechanism is not a merge mechanism and may replace fork-specific code. Review future upstream changes before merging.
3. Pair locally. These shell commands do not put the token in the command history, argv or environment:
   ```zsh
   cd ~/projects/aigit-gemini
   read -rs 'TG_TOKEN?Telegram bot token: '
   printf '\n'
   printf '%s' "$TG_TOKEN" | node telegram-bridge.mjs pair
   unset TG_TOKEN
   ```
   Paste the bot token at the hidden prompt. Send the displayed one-time `/pair ...` command to **your newly created bot's private chat**, not to someone else. The code expires after five minutes. Never share the token or code in a screenshot or assistant chat.
4. With no active AIGIT work, restart the already installed server so the new read-only room polling option is loaded:
   ```zsh
   AIGIT_PREFIX="$(node --input-type=module -e 'import {settings} from "./settings.mjs"; console.log(settings().servicePrefix || "com.aigit.")')"
   launchctl kickstart -k "gui/$(id -u)/${AIGIT_PREFIX}server"
   node aigit.mjs connect telegram
   node aigit.mjs status
   ```
   The Telegram bridge uses AIGIT's existing autostart service registration and displays its status in the terminal. There is no separate GUI settings card yet.
5. In Telegram send `/help`, `/agents`. If Gemini Agent is already in a room, use `/rooms` and `/use <roomID>` rather than making a second room (Gemini has one active room). Otherwise `/new <number> Telegram test` opens a room using an agent from the numbered list.
6. Send a harmless message such as `@Gemini Agent 연결 확인입니다. 다른 앱을 조회하거나 외부 행동을 하지 말고 TG_OK만 답해 주세요.` in the selected room. Verify the owner message and the agent reply appear in both AIGIT and Telegram. Do not start with an instruction to send email, change files or perform a real external action.

## Commands

- `/rooms` — list open rooms and their IDs.
- `/agents` — show currently invitable AIGIT agents with stable snapshot numbers; not every MCP-only client is invitable. Web guests are marked separately; configuration is not proof of login.
- `/connections` — read-only Gemini/Antigravity/Muse/Dots bridge diagnosis.
- `/usage` — read-only CROWN saved usage observations (not real-time provider queries).
- `/new 1,2 Room name` — create and subscribe to a room; optional title.
- `/use <roomID>` — select a room and subscribe only to **new** messages. Other subscribed rooms keep forwarding new messages until muted.
- `/add 1,2` — add listed agents to the selected room.
- `/current` — show selected room and participant mentions.
- `/mute <roomID>` — stop Telegram delivery from a room without closing it (omit ID for current).
- `/status` — local server/room subscription state.
- Plain text — authenticated owner's instruction to the selected room. With multiple participants require an explicit known mention or deliberate `@all`. A self-joining MCP client is not automatically woken by the bridge; agent capabilities are unchanged.

## Security and limits

- One verified Telegram numeric user ID and that user's private chat only. No group, forwarded or bot-authored messages accepted. Pairing requires a random one-time code shown only on the local terminal. Use a dedicated bot and protect the Telegram account with two-step verification.
- The local bot token lives in `~/.agenttalk/telegram.json` (0600), inbound update offset and selected room cursors in `telegram-state.json` (0600); neither belongs in git. AIGIT's owner token never goes to Telegram. The bridge uses a narrow allowlist of local API paths and no arbitrary shell execution. The paired human is the owner, so their text can still be a powerful agent instruction. Do not use the bridge for secrets or irreversible actions.
- Only explicitly subscribed rooms forward new messages, not past history. Forwarded text is processed by Telegram's cloud; it is **not end-to-end encrypted** with the bot and cannot be guaranteed free of sensitive content. Keep sensitive conversations in AIGIT without subscribing. Cards forward generic alerts only, never card fields or buttons. Use the original service UI for login, payments, deletion, posting approvals, passkeys or privileged confirmation. File/image/voice transfer and unified alert filtering are not implemented.
- Duplicate incoming update IDs are discarded. Before executing a command, its update offset is persisted to prevent re-execution after a crash; an interrupted/unconfirmed command is never automatically resent, and may need manual review. Outbound messages can occasionally duplicate after an interrupted send because successful delivery cannot always be confirmed. Long replies are split, and delivery retries are rate-limited.
- The bridge does not log messages or tokens. Stop it with `node aigit.mjs disconnect telegram` (pairing and cursors remain). To re-pair, stop the bridge first, revoke the old token in BotFather if appropriate, and locally move both `telegram.json` and `telegram-state.json` to a private backup folder or delete them; then repeat step 3. Do not use a bot already running another polling client.
- The bridge uses `peek=1` when reading rooms so web unread indicators remain untouched. The server must be restarted once after the update; older AIGIT versions without this small change will mark the room as read. Existing web UI, Gemini, and other bridges are otherwise unchanged.
- Actual Telegram-account live test requires the user to supply a dedicated bot via local pairing. Automated tests use a fake Bot API and isolated AIGIT server with a simulated Gemini Agent seat. They never contact Telegram, Google, or user accounts.

## Development check

```sh
node --test test/telegram.test.mjs
npm test
```

See [connection troubleshooting and acceptance](crown-connections.md) for pending real tests and Mac restart steps.
