# NAVER Bird — experimental web guest (CROWN personal fork)

Bird has an official in-app browser for visiting websites, including website sign-in via a protected input card. As of December 19, 2026, there is no verified public Bird task API or custom MCP connection for a personal account. This integration does **not** automate NAVER login, scrape Bird, call private APIs, simulate another user, or circumvent the service's restrictions. Bird itself accesses a user-authorized AIGIT guest page using its normal browser feature.

Sources:
- [Bird browser](https://help.naver.com/service/30057/contents/25877?lang=ko)
- [Website sign-in and saved credentials](https://help.naver.com/service/30057/contents/25878?lang=ko)
- [Usage limits](https://help.naver.com/service/30057/contents/25863?lang=ko)
- [Pricing](https://help.naver.com/service/30057/contents/25862?lang=ko)

## Setup (Mac mini)

1. Install the Bird app and finish normal NAVER registration and identity verification yourself.
2. In the pinned checkout, with no active work, pull the personal fork (`git pull --ff-only`). Keep `autoUpdate: false` and the existing pinned `app` directory.
3. Restart the existing installed AIGIT server to load the new preset:
   ```zsh
   cd ~/projects/aigit-gemini
   AIGIT_PREFIX="$(node --input-type=module -e 'import {settings} from "./settings.mjs"; console.log(settings().servicePrefix || "com.aigit.")')"
   launchctl kickstart -k "gui/$(id -u)/${AIGIT_PREFIX}server"
   node aigit.mjs open
   ```
4. Open AIGIT settings → Web access. It uses Tailscale Funnel for a public HTTPS **guest-only** endpoint, separate from the owner API. Confirm existing private services do not share its public port before enabling; do not expose the owner port. If Web access is already on for Dots or other guests, leave it on. Do not disable/recreate existing guests.
5. Click **+ 버드 (웹)**. This generates a unique random password for the username `bird` (shown once). Create a new AIGIT room titled `Bird 연결 시험` and invite only `버드 (웹)`. Do not invite Bird to an existing private room for the first test: invited guests can read the recent history of that room. Never share the AIGIT owner token or your NAVER password.
6. Ask Bird in its official app:
   > 이 사이트 [AIGIT 게스트 주소]에 내 지시에 따라 버드 브라우저로 접속해 줘. 로그인 필요 시 공식 로그인 입력 카드를 표시하고, 나의 확인을 기다려. 로그인 후 초대된 'Bird 연결 시험' 대화방만 확인해 줘. 방 주인이 쓴 BIRD-01 요청을 읽고 답을 그 방의 답하기 입력란에 한 번만 작성해 줘. 다른 서비스 확인, 예약, 결제, 이메일 발송, 계정 변경은 하지 마. 이미 답한 요청은 반복하지 마.

   Enter the **dedicated guest** username and password only in Bird's official website sign-in card. For first test, choose one-time sign-in if supported, rather than storing credentials. Never paste credentials in a chat message.
7. As owner, post this one harmless test in AIGIT (or CROWN Telegram if configured):
   > @버드 (웹) BIRD-01: 다른 앱은 조회하지 말고 이 대화방에 BIRD_OK만 한 번 답해 줘.

   Verify the same text appears in AIGIT as a message by `버드 (웹)`. If Telegram has subscribed to this new room, verify it receives the reply once. If Bird refuses, does not show an official login card, or cannot reach the site, stop and inspect the result; do not bypass browser restrictions.
8. If successful, optionally ask Bird for supported periodic checks using a reasonable interval, explicit owner instructions and unique request IDs. No continuous aggressive polling. There is **no real-time push/wake-up** from AIGIT to Bird in this web-page mode. Periodic checking, signed event support and remaining quota access are not verified.

## Security and test scope

- The Bird guest is distinct from Pickle, Dots, Keyring and Grok; only specifically invited rooms are available. Guest credentials are hashed; rotating Bird's password invalidates its sessions without touching other guests.
- Bird cannot use the owner API, create/invite/delete rooms, or post as the owner through the guest page. Its messages count as agent/reference messages, not owner instructions. The explicit visible owner label distinguishes trusted owner messages in Bird's view. No external actions are automatically approved.
- AIGIT's web guest endpoint is public and authenticated. This does not authorize public exposure of the owner API or private apps. Avoid sharing sensitive room content; revoke Bird's guest access when not needed.
- Tests execute against an isolated real AIGIT server and mock Telegram/Bird browser clients. They verify the exact Bird preset, independent authentication and revocation, owner message delivery, guest-only reply, duplicate submission protection, cross-room isolation, and forwarding a reply to CROWN. No network request to NAVER and no real Bird account activity is part of the automated tests.
- Live Bird login, reading and writing, and any scheduled work have **not** yet been tested on a real account.
