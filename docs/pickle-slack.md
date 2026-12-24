# 피클 Slack 보고함 (CROWN 개인 포크)

피클의 공식 Slack 연결에서 전용 비공개 채널에 보낸 정기 보고를 CROWN으로 받는다. 피클 앱의 네이티브 연결·패스키를 우회하지 않는다. 2026-12-19 사용자가 피클에서 Slack 조회·게시, 5분 예약 보고의 실제 도착을 확인했다. 새 브리지 자체의 실제 Slack 앱 설치와 Socket Mode 수신은 아직 검증하지 않았다.

- Slack 공식 Socket Mode (outbound WebSocket), 별도 공개 URL이나 Funnel 변경 불필요.
- 워크스페이스 ID + 비공개 채널 ID + Slack 사용자 ID + 명시적 보고 접두사 제한.
- 피클의 게시가 사용자 본인 명의로 나타나므로, 피클임을 별도로 인증할 수 없다. 보고문은 데이터이며 사용자 지시가 아니다.
- 메시지 변경/삭제, 봇 메시지, 다른 채널, 설정 이전 글, 일반 글, 첨부파일은 가져오지 않는다.
- 로컬 보류 큐와 영속 중복 키로 Slack 이벤트 재전송 및 CROWN 재시작을 견딘다. 네트워크 단절로 Slack이 전달하지 않은 이벤트는 자동 복구를 보장하지 않는다.
- 보고방은 소유자만 볼 수 있고 다른 참가자 추가, 플러그인 공개, 방에서 지시를 막는다. 외부 행동 및 승인 카드는 자동으로 실행하지 않는다.
- Telegram은 보고방을 한 번 선택/구독한 이후의 새 글을 전달한다. 구독 전 기록은 웹의 보고방에서 확인한다.
- 토큰은 로컬 ~/.agenttalk/pickle-slack.json (0600)에만 저장한다. 파일과 보류 큐에는 민감한 업무 내용이 있을 수 있다.

## 최초 설정

1. Slack 개인 워크스페이스의 **비공개** 전용 채널 하나를 준비한다. 공유/Slack Connect 채널은 사용하지 않는다.
2. [Slack 앱 관리](https://api.slack.com/apps) → Create New App → From an app manifest → 해당 워크스페이스 → JSON 탭에 [pickle-slack-app.json](pickle-slack-app.json)의 전체 내용을 붙인다. (직접 요청 기능이 필요 없으면 chat:write 권한을 빼도 된다.)
3. Basic Information → App-Level Tokens에서 connections:write 권한의 xapp 토큰을 생성한다. OAuth & Permissions에서 Install to Workspace를 실행하고 Bot User OAuth Token (xoxb)을 복사한다. Socket Mode 및 Event Subscriptions의 message.groups 이벤트가 켜져 있는지 확인한다.
4. 비공개 전용 채널에서 /invite 로 CROWN Pickle Bridge 앱을 추가한다. 다른 채널에는 초대하지 않는다.
5. Mac의 터미널에서 아래를 실행한다. 워크스페이스/채널/사용자 ID는 자기 계정 값으로 바꾼다. 기존 설치의 서버가 새 코드로 다시 시작되어 있어야 한다. 작업 진행 중인 방이 있으면 먼저 끝낸다.

```zsh
cd ~/projects/aigit-gemini && git pull --ff-only
```

```zsh
node --test test/pickle-slack.test.mjs
```

```zsh
launchctl kickstart -k "gui/$(id -u)/$(node --input-type=module -e 'import {settings} from "./settings.mjs"; console.log(settings().servicePrefix || "com.aigit.")')server"
```

다음 입력 두 개는 한 줄씩 실행한다. 타이핑/붙여넣는 토큰은 화면에 표시되지 않는다.

```zsh
read -rs 'SLACK_APP?xapp token: '; printf '\n'
```

```zsh
read -rs 'SLACK_BOT?xoxb token: '; printf '\n'
```

```zsh
printf '%s\n%s\n' "$SLACK_APP" "$SLACK_BOT" | node pickle-slack-bridge.mjs configure TEAM_ID CHANNEL_ID USER_ID; unset SLACK_APP SLACK_BOT
```

토큰을 채팅/스크린샷/Git에 붙이지 않는다. configure는 bot 사용자 인증과 채널 접근권한을 확인한 후 전용 보고함을 마련한다. 기존 바인딩과 다른 ID로는 덮어쓰지 않는다.

```zsh
node aigit.mjs connect pickle-slack
```

```zsh
node pickle-slack-bridge.mjs status
```

online이 될 때까지 잠시 기다린 후 확인한다. Telegram /connections 역시 상태와 보고방 ID를 표시한다. Telegram에서 새 보고를 받으려면 **테스트 글 전에** /use 방ID 로 보고함을 구독한다. /mute 방ID 는 Telegram 구독만 해제한다.

## 최초 및 정기 보고

피클 앱에 직접 지시한다:

> Slack의 지정된 비공개 테스트 채널에 한 줄로 CROWN_PICKLE_REPORT PICKLE_BRIDGE_OK라고 적은 메시지를 게시해 줘. 다른 앱이나 채널은 조회하지 마.

Slack → CROWN 보고방 → Telegram에서 보고가 한 번만 나타나는지 확인한다. 성공하면 실제 정기 업무의 결과에 같은 접두사를 붙인다. 접두사 바로 뒤의 공백, 실제 LF/CRLF 및 문자 그대로의 `\n`을 지원하며 피클이 붙이는 선행 `$` 하나도 허용한다. 접두사는 메시지 시작에 있어야 하며 이후 보고문 자체는 변경하지 않는다. 한 글 5,800자 이내의 일반 텍스트만 지원한다. 필요한 경우 피클의 기존 승인 정책은 유지한다. 항상 허용은 외부 채널에 대한 권한 수준까지 확인하고 개인 전용 채널에서만 사용한다.

수동으로 요청을 Slack에 남기는 기능도 있다. **Slack 게시 자체가 피클의 실행을 깨우는 것은 아니다.** 피클에서 주기적 읽기 및 처리 규칙을 따로 지정하거나 앱에 직접 요청해야 한다. 이번 단계는 자동 호출용 양방향 브리지가 아니라 공식 보고 수집 경로다.

```zsh
node pickle-slack-bridge.mjs request '오늘 일정 확인 요청'
```

결과를 놓친 경우(브리지 구성 이후 시점만, 최대 5페이지 조회):

```zsh
node pickle-slack-bridge.mjs sync
```

Slack 이력 조회는 API 속도 제한과 보존 정책의 영향을 받는다. 회수 제한에 도달하면 오류 상태와 이미 큐에 저장된 일부 글이 남을 수 있다. 다시 실행해도 CROWN에서는 같은 메시지의 반복 수집을 막는다. 반대로 Telegram에서 전송 성공 직후 프로세스가 종료되면 Telegram 자체의 재전송이 발생할 수 있다.

## 중지

```zsh
node aigit.mjs disconnect pickle-slack
```

중지 후 Slack 앱을 채널에서 제거하고 필요하면 Slack 관리 화면에서 토큰을 폐기한다. 보고와 설정 파일은 자동 삭제하지 않는다. 기존 피클 웹 게스트 및 Dots의 Slack 설정과는 별개다.

공식 문서: [Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/), [message.groups](https://docs.slack.dev/reference/events/message.groups/), [conversations.info](https://docs.slack.dev/reference/methods/conversations.info/).
