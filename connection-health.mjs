// Fixed diagnostic vocabulary only; no logs, account identifiers, user content or credentials.
export const GEMINI_PROBLEMS = Object.freeze({
  checking:'화면 접속 확인 중',
  no_tab:'Aside에서 로그인된 Gemini Agent 탭을 열어 주세요',
  multiple_tabs:'Gemini Agent 탭을 하나만 남겨 주세요',
  tab_changed:'기존 탭이 바뀌었습니다. 탭 확인 후 브리지를 다시 시작해 주세요',
  wrong_page:'Agent 전용 로그인 화면을 확인해 주세요',
  composer:'입력창 식별 실패. probe로 확인해 주세요',
  response:'응답 영역 식별 실패. probe로 확인해 주세요',
  busy:'Gemini Agent가 응답 중입니다',
  draft:'작성 중인 글이 있습니다. 직접 확인해 주세요',
  aside:'Aside REPL 연결 실패. Mac에서 probe로 확인해 주세요',
  unknown:'브라우저 준비 상태를 확인하지 못했습니다. Mac에서 probe로 확인해 주세요'
})
export const normalizeGeminiProblem = value => typeof value==='string'&&Object.hasOwn(GEMINI_PROBLEMS,value)?value:'unknown'
export function formatConnections(h) {
  const g=h?.gemini || {}, t=h?.tool || {}, d=h?.dots || {}, m=h?.muse || {}
  const gs=g.state==='ready'?'초대 가능 (응답 검증 별도)':g.state==='offline'?'브리지 신호 없음. Mac에서 상태 확인':GEMINI_PROBLEMS[normalizeGeminiProblem(g.problem)]
  const agy=t.antigravity===true?'CLI 초대 가능 (로그인·응답 검증 별도)':t.online===true?'agy가 도구 다리 목록에 없음. Mac에서 agy 및 도구 다리 확인':'도구 다리 신호 없음'
  const dots=d.slack==='online'?'Slack 다리 작동 중':d.slack==='configured'?'Slack 설정됨, 다리 신호 없음':'Slack 미설정'
  const web=d.web==='configured'?'MCP/웹 손님 초대 가능 (계정 연결 검증 별도)':d.web==='disabled'?'웹 연결 꺼짐':'MCP/웹 손님 미설정'
  const muse=m.state==='online'?'브리지 신호 있음 (실제 답변 검증 별도)':m.state==='configured'?'프로필 있음, 브리지 신호 없음':'브리지 신호 없음'
  const room=typeof g.room==='string'&&/^[a-f0-9]{8}$/.test(g.room)?' · 기존 방 /use '+g.room:''
  return ['연결 진단 (실제 답변을 보낸 것은 아님)','Gemini Agent: '+gs+room,'Antigravity: '+agy,'뮤즈: '+muse,'Dots: '+dots+' / '+web].join('\n')
}
