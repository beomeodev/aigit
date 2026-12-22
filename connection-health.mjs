// Fixed diagnostic vocabulary only; no logs, account identifiers, user content or credentials.
export const ASIDE_PROBLEMS=Object.freeze({
  aside_window:'Aside 프로필에 일반 브라우저 창이 없습니다. 백그라운드 창 상태를 확인해 주세요',
  aside_profile:'Aside 로컬 프로필이 데몬에 연결되지 않았습니다',
  aside_config:'Aside 계정·프로필 설정을 확인해 주세요',
  aside_timeout:'Aside REPL 응답 시간 초과. 자동 재전송하지 않습니다'
})
export const GEMINI_PROBLEMS = Object.freeze({
  ...ASIDE_PROBLEMS,
  checking:'화면 접속 확인 중',
  no_tab:'Aside에서 로그인된 Gemini Agent 탭을 열어 주세요',
  multiple_tabs:'Gemini Agent 탭을 하나만 남겨 주세요',
  tab_changed:'기존 탭이 바뀌었습니다. 동일 프로필에 탭을 한 개 남기면 유휴 상태에서 재연결합니다',
  wrong_page:'Agent 전용 로그인 화면을 확인해 주세요',
  composer:'입력창 식별 실패. probe로 확인해 주세요',
  response:'응답 영역 식별 실패. probe로 확인해 주세요',
  busy:'Gemini Agent가 응답 중입니다',
  draft:'작성 중인 글이 있습니다. 직접 확인해 주세요',
  aside:'Aside REPL 연결 실패. Mac에서 probe로 확인해 주세요',
  unknown:'브라우저 준비 상태를 확인하지 못했습니다. Mac에서 probe로 확인해 주세요'
})
export const normalizeGeminiProblem = value => typeof value==='string'&&Object.hasOwn(GEMINI_PROBLEMS,value)?value:'unknown'
export const MUSE_PROBLEMS = Object.freeze({
  ...ASIDE_PROBLEMS,
  checking:'화면 접속 확인 중',
  no_tab:'Aside에서 로그인된 muse.ai 탭을 한 개 열어 주세요',
  multiple_tabs:'Aside의 muse.ai 탭을 하나만 남겨 주세요',
  tab_changed:'기존 뮤즈 탭이 바뀌었습니다. 동일 프로필에 탭을 한 개 남기면 유휴 상태에서 재연결합니다',
  wrong_page:'뮤즈 로그인 또는 대화 화면을 확인해 주세요',
  composer:'뮤즈 입력창을 하나로 식별하지 못했습니다. status로 확인해 주세요',
  draft:'뮤즈에 작성 중인 글이 있습니다. 직접 확인해 주세요',
  aside:'Aside REPL 연결 실패. Mac에서 status로 확인해 주세요',
  thread:'뮤즈 사이드 채팅을 확인하지 못했습니다. 자동 재전송하지 않습니다',
  previous:'이전 요청의 전송 여부를 확인할 수 없습니다. 자동 재전송하지 않습니다',
  busy:'뮤즈가 응답 중입니다. 완료 후 다시 요청해 주세요',
  long:'한 번에 전송할 글이 너무 깁니다',
  approval:'뮤즈 승인 또는 동작 단추는 원래 앱에서 직접 확인해 주세요',
  timeout:'이 요청의 완료 응답을 확인하지 못했습니다. 뮤즈 사이드 채팅을 확인해 주세요. 자동 재전송하지 않습니다',
  unknown:'뮤즈 브라우저 준비 상태를 확인하지 못했습니다'
})
export const normalizeMuseProblem = value => typeof value==='string'&&Object.hasOwn(MUSE_PROBLEMS,value)?value:'unknown'
export function formatConnections(h) {
  const g=h?.gemini || {}, t=h?.tool || {}, d=h?.dots || {}, m=h?.muse || {}
  const gs=g.state==='ready'?'초대 가능 (응답 검증 별도)':g.state==='offline'?'브리지 신호 없음. Mac에서 상태 확인':GEMINI_PROBLEMS[normalizeGeminiProblem(g.problem)]
  const agy=t.antigravity===true?'CLI 초대 가능 (로그인·응답 검증 별도)':t.online===true?'agy가 도구 다리 목록에 없음. Mac에서 agy 및 도구 다리 확인':'도구 다리 신호 없음'
  const dots=d.slack==='online'?'Slack 다리 작동 중':d.slack==='configured'?'Slack 설정됨, 다리 신호 없음':'Slack 미설정'
  const web=d.web==='configured'?'MCP/웹 손님 초대 가능 (계정 연결 검증 별도)':d.web==='disabled'?'웹 연결 꺼짐':'MCP/웹 손님 미설정'
  const muse=m.state==='ready'?'초대 가능 (응답 검증 별도)':m.state==='unready'?MUSE_PROBLEMS[normalizeMuseProblem(m.problem)]:m.state==='online'?'브리지 신호 있음 (실제 답변 검증 별도)':m.state==='configured'?'프로필 있음, 브리지 신호 없음':'브리지 신호 없음'
  const room=typeof g.room==='string'&&/^[a-f0-9]{8}$/.test(g.room)?' · 기존 방 /use '+g.room:''
  const pickle=h?.pickleSlack
  const pickleLine=pickle?['피클 Slack: '+({online:'보고 수신 대기 중',offline:'브리지 신호 없음',unconfigured:'설정 안 됨',room_unavailable:'보고방 상태 확인 필요',waiting:'연결 확인 중',queue_full:'보류 큐 확인 필요'}[pickle.state]||'상태 확인 필요')+(typeof pickle.room==='string'&&/^[a-f0-9]{8}$/.test(pickle.room)?' · /use '+pickle.room:'')]:[]
  return ['연결 진단 (실제 답변을 보낸 것은 아님)','Gemini Agent: '+gs+room,'Antigravity: '+agy,'뮤즈: '+muse,'Dots: '+dots+' / '+web,...pickleLine].join('\n')
}
