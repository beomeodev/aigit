// Owner terminal interface for CROWN. No automatic execution via ordinary text.
const HELP=`CROWN Core (소유자 전용)
  crown workflow new <JSON파일> <요청ID>
  crown workflow list | show <워크플로우ID>
  crown workflow start <워크플로우ID> [--share-results]
  crown workflow pause | cancel <워크플로우ID>
  crown workflow review <워크플로우ID> <accept|reject>
  crown controller status | enable [plan|dispatch] | disable
  crown agents                 에이전트·가용성·대상 ID
  crown usage                  잔여 한도 및 관측 시각
  crown usage refresh codex    공식 Codex 한도 조회 (모델 호출 없음)
  crown usage subscription <codex|antigravity>  구독 및 한도 검증 (모델 호출 없음)
  crown usage inspect antigravity  공식 CLI JSON 원본 (로컬 확인 전용; 자동 환산 없음)
  crown quota-set <pool> <구간> <잔여%> [초기화 ISO 시각]
  crown new <research|draft|review|code-review|general> <요청>
  crown plan <작업ID>          현재 배정 추천
  crown dispatch <작업ID> <대상ID|auto> [--room 방ID] [--allow-unknown]
  crown tasks                  작업 현황
  crown show <작업ID>          요청·응답·이력
  crown review <작업ID> <accept|reject>  결과 검수 (외부 행동 승인 아님)
  crown cancel <작업ID>        추적 종료 (외부 실행 중단은 아님)
new/plan은 전송하지 않습니다. dispatch만 실제 지시를 전달합니다.`
const time=n=>n==null?'미확인':new Date(n).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})
const status={ready:'전송 가능',manual:'웹 수동 확인 필요',busy:'작업 중/예약',unverified:'가용성 미확인',unknown:'미확인',stale:'관측 만료',known:'확인됨',exhausted:'한도 소진',draft:'미전송',dispatching:'전송 확인 중','awaiting-reply':'응답 대기','awaiting-review':'검수 대기','workflow-result':'중간 결과 수신',blocked:'차단',uncertain:'수동 확인 필요',completed:'검수 완료',rejected:'반려',cancelled:'추적 종료',failed:'실패'}
const label=s=>status[s]||s
const usage=q=>q.remaining===null?label(q.state):`${q.remaining}% 잔여 (${label(q.state)})`
function plans(r) {
  console.log(`${r.id} · ${label(r.state)}`)
  if(!r.recommendations?.length)return console.log('현재 배정 가능한 에이전트가 없습니다.')
  for(const [i,e] of r.recommendations.entries())console.log(`${i+1}. ${e.name} · ${e.target} · ${label(e.availability)} · ${usage({state:e.quota,remaining:e.remaining})}${e.requiresRoom?' · 기존 방 필수: '+(e.rooms.join(',')||'유휴 1인 방 없음'):e.rooms.length?' · 재사용 옵션: '+e.rooms.join(','):''}`)
  console.log('아직 전송하지 않았습니다. crown dispatch 작업ID 대상ID (또는 auto: 확인된 한도의 자동 전송 대상만)')
}
function printQuota(q){console.log(usage(q));for(const w of q.windows)console.log(`  ${w.label} · ${w.remaining}% 남음 · ${w.source==='manual'?'수동 입력':w.source==='agy-usage'?'Antigravity 공식 조회':'Codex 공식 조회'} · 관측 ${time(w.observedAt)} · 초기화 ${time(w.resetAt)}${w.fresh?'':' · 만료'}`)}
export async function runCrown(args,owner) {
  const [cmd,...a]=args, post=(action,b={})=>owner('POST','/api/crown',{action,...b}), snapshot=()=>owner('GET','/api/crown')
  if(!cmd||['help','--help','-h'].includes(cmd))return console.log(HELP)
  if(cmd==='workflow'){
    const [sub,...p]=a
    let result
    if(sub==='new'&&p.length===2){const fs=await import('node:fs');result=await post('workflow-create',{definition:JSON.parse(fs.readFileSync(p[0],'utf8')),request_id:p[1]})}
    else if(sub==='list'&&!p.length)result=await post('workflow-list')
    else if(sub==='show'&&p.length===1)result=await post('workflow-status',{id:p[0]})
    else if(sub==='start'&&(p.length===1||p.length===2&&p[1]==='--share-results'))result=await post('workflow-start',{id:p[0],share_results:p[1]==='--share-results'})
    else if(['pause','cancel'].includes(sub)&&p.length===1)result=await post('workflow-'+sub,{id:p[0]})
    else if(sub==='review'&&p.length===2)result=await post('workflow-review',{id:p[0],verdict:p[1]})
    else throw Error(HELP)
    return console.log(JSON.stringify(result,null,2))
  }
  if(cmd==='controller'){const {controllerCommand}=await import('./crown-controller-auth.mjs');const c=controllerCommand(a);return console.log(JSON.stringify(c,null,2))}
  if(cmd==='agents'&&!a.length){const s=await snapshot();for(const x of s.agents){console.log(`${x.name} · ${x.pool} · ${usage(x.quota)}`);if(!x.targets.length)console.log('  초대할 수 있는 전송 경로 없음');for(const t of x.targets)console.log(`  ${t.id} · ${t.name} · ${label(t.status)}${t.rooms.length?' · 유휴 방 '+t.rooms.join(','):''}`)}return}
  if(cmd==='usage'&&a.length===0){for(const x of (await snapshot()).agents){console.log(`${x.name} · ${x.pool}`);printQuota(x.quota)}return}
  if(cmd==='usage'&&a.join(' ')==='inspect antigravity'){const {inspectAntigravity}=await import('./crown-quota.mjs');return console.log(JSON.stringify(await inspectAntigravity(),null,2))}
  if(cmd==='usage'&&a[0]==='subscription'&&a.length===2&&['codex','antigravity'].includes(a[1])){const r=await post('subscription-'+a[1]);console.log(JSON.stringify(r,null,2));return}
  if(cmd==='usage'&&a.join(' ')==='refresh codex')return printQuota(await post('quota-codex'))
  if(cmd==='quota-set'&&(a.length===3||a.length===4)) {const resetAt=a[3]?Date.parse(a[3]):null;if(!a[2].trim()||(a[3]&&!Number.isFinite(resetAt)))throw Error('잔여 % 또는 ISO 시각을 확인하세요.');return printQuota(await post('quota',{pool:a[0],label:a[1],remaining:Number(a[2]),resetAt}))}
  if(cmd==='new'&&a.length>=2)return plans(await post('create',{category:a[0],text:a.slice(1).join(' ')}))
  if(cmd==='plan'&&a.length===1)return plans(await post('plan',{id:a[0]}))
  if(cmd==='dispatch'&&a.length>=2){const [id,target,...flags]=a,b={id,target};while(flags.length){const f=flags.shift();if(f==='--room'&&flags[0]&&!b.room)b.room=flags.shift();else if(f==='--allow-unknown'&&!b.allowUnknown)b.allowUnknown=true;else throw Error('지원하지 않는 전송 옵션입니다.')}const t=await post('dispatch',b);return console.log(`${t.id} · ${label(t.state)} · 방 ${t.target.room}\n${t.reason}`)}
  if(cmd==='tasks'&&!a.length){const ts=(await snapshot()).tasks;return console.log(ts.length?ts.map(t=>`${t.id} · ${label(t.state)} · ${t.target?.provider||'미배정'} · ${t.preview}`).join('\n'):'아직 등록된 작업이 없습니다.')}
  if(cmd==='show'&&a.length===1){const t=await owner('GET','/api/crown?id='+encodeURIComponent(a[0]));return console.log(JSON.stringify(t,null,2))}
  if(cmd==='review'&&a.length===2){const t=await post('review',{id:a[0],verdict:a[1]});return console.log(`${t.id} · ${label(t.state)} · ${t.reason}`)}
  if(cmd==='cancel'&&a.length===1){const t=await post('cancel',{id:a[0]});return console.log(`${t.id} · ${label(t.state)} · ${t.reason}`)}
  throw Error(HELP)
}
