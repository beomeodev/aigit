// Explicit, isolated live smoke test. No service registration or changes to ~/.agenttalk.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { HOME } from '../settings.mjs'
import { GEMINI_AGENT, readAgentConfig, writeAgentConfig } from '../gemini-agent-config.mjs'
import { AgentBrowser, checkedState } from '../gemini-agent-bridge.mjs'

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const EXPECTED='AIGIT_SMOKE_OK'
const prompt='연결 시험입니다. 연결된 앱이나 과거 대화를 조회하지 말고, 아무 외부 행동도 하지 마세요. 첫 줄에 AIGIT_SMOKE_OK만 쓰고 다음 줄에 브리지가 요청한 식별자를 붙여 주세요.'
const children=[]
let home=null, room=null, api=null, cleaning=false, preflight=null
async function stop() {
  if(cleaning)return;cleaning=true;preflight?.close()
  if(room&&api){try{await api('POST',`rooms/${room}/end`,{})}catch{}}
  for(const c of children)if(c.exitCode===null&&c.signalCode===null)c.kill()
  await Promise.all(children.map(c=>new Promise(resolve=>{if(c.exitCode!==null||c.signalCode!==null)return resolve();const timer=setTimeout(()=>{c.kill('SIGKILL');resolve()},1500);c.once('close',()=>{clearTimeout(timer);resolve()})})))
  if(home)fs.rmSync(home,{recursive:true,force:true})
}
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>{stop().finally(()=>process.exit(130))})

function availablePort() {
  return new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(e=>e?reject(e):resolve(port))})})
}
function start(file,args,env) {
  const c=spawn(process.execPath,[path.join(root,file),...args],{env,stdio:['ignore','pipe','pipe']})
  children.push(c);c.stdout.resume();c.stderr.resume();c.on('error',()=>{});return c
}
function existingBridge() {
  try{const pid=Number(fs.readFileSync(path.join(HOME,'gemini-agent-bridge.pid'),'utf8'));if(!Number.isSafeInteger(pid)||pid<1)return false;process.kill(pid,0);return true}catch(e){return e.code==='EPERM'}
}
async function main() {
  if(!process.argv.includes('--send'))throw new Error('실제 Gemini에 무해한 단일 테스트 메시지를 보내려면 --send를 붙이세요.')
  if(existingBridge())throw new Error('이미 Gemini Agent 브리지가 실행 중입니다. 기존 연결을 중지한 뒤 시험하세요.')
  const config=readAgentConfig();if(!config)throw new Error('Gemini Agent 설정을 읽을 수 없습니다.')
  preflight=new AgentBrowser(config)
  try{checkedState(await preflight.snapshot(),config,{empty:true})}finally{preflight.close();preflight=null}
  console.log('1/4 기존 Gemini 탭 및 빈 입력창 확인')
  home=fs.mkdtempSync(path.join(os.tmpdir(),'aigit-gemini-smoke-'));fs.chmodSync(home,0o700)
  writeAgentConfig(config,home)
  fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({owner:'AIGIT 연결 시험',machines:[],office:{enabled:false},autoUpdate:false}),{mode:0o600})
  const port=await availablePort(),env={...process.env,AGENTTALK_HOME:home,AGENTTALK_PORT:String(port),AGENTTALK_NO_AUTOUPDATE:'1',AGENTTALK_NO_OFFICE:'1'}
  const server=start('server.mjs',[],env)
  const base=`http://127.0.0.1:${port}/api/`
  let token
  for(let i=0;i<100;i++){
    try{const r=await fetch(base+'hello',{signal:AbortSignal.timeout(500)}),j=await r.json();if(j.pid===server.pid&&j.app==='agenttalk'){token=fs.readFileSync(path.join(home,'owner.token'),'utf8').trim();if(token)break}}catch{}
    await sleep(100)
  }
  if(!token)throw new Error('격리 시험 서버를 띄우지 못했습니다.')
  api=async(method,endpoint,body)=>{
    const r=await fetch(base+endpoint,{method,headers:{'x-agenttalk':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)})
    const j=await r.json();if(!r.ok)throw new Error(`격리 서버 API 오류 (HTTP ${r.status})`);return j
  }
  console.log('2/4 별도 임시 AIGIT 서버 실행')
  const bridge=start('gemini-agent-bridge.mjs',['run'],env)
  let ready=false;const readyUntil=Date.now()+45000
  while(Date.now()<readyUntil){
    if(bridge.exitCode!==null)break
    const j=await api('GET','peers?v=2')
    if(j.machines?.some(m=>m.sessions?.some(s=>s.machine===GEMINI_AGENT))){ready=true;break}
    await sleep(1000)
  }
  if(!ready)throw new Error('Gemini 브리지가 준비 상태가 되지 않았습니다. probe와 브라우저 창을 확인하세요.')
  console.log('3/4 Gemini Agent 초대 및 테스트 메시지 1건 전송')
  const created=await api('POST','rooms',{kind:'chat',title:'Gemini 연결 시험',who:[{machine:GEMINI_AGENT,key:'gemini-agent:personal'}]})
  room=created.id;if(!room)throw new Error('시험 대화방을 만들지 못했습니다.')
  await api('POST',`rooms/${room}/tell`,{text:prompt})
  const deadline=Date.now()+260000
  let lastProgress=Date.now()
  while(Date.now()<deadline){
    const view=await api('GET',`rooms/${room}`)
    const reply=view.messages?.find(m=>m.kind==='talk'&&m.from==='Gemini Agent')
    if(reply){
      if(reply.text.trim()===EXPECTED){
        console.log('4/4 ROUND_TRIP_OK: Gemini 응답 1건을 AIGIT 방에서 확인했습니다.')
        return
      }
      if(reply.text.startsWith('(Gemini Agent: ')){
        // The bridge uses this exact prefix for its own errors. Do not print arbitrary model output.
        const reasons=['Aside REPL 응답 시간이 초과되었습니다.','Aside REPL 실행 결과를 확인할 수 없습니다.','Aside에서 Gemini 화면 동작을 완료하지 못했습니다.','Gemini Agent 요청을 안전하게 보낼 수 없었습니다. 입력창과 보내기 버튼을 직접 확인해 주세요. 자동 재전송하지 않습니다.','Gemini Agent에서 이 요청의 완료 응답을 확인하지 못했습니다. 비서 화면에서 결과 또는 승인 대기를 확인해 주세요. 자동 재전송하지 않습니다.','동일 식별자의 응답이 여러 개여서 전달하지 않았습니다.','Gemini Agent에 작성 중인 글이 있어 건드리지 않았습니다.','Gemini Agent가 이미 응답 중입니다. 끝난 뒤 다시 요청해 주세요.']
        const reason=reasons.find(x=>reply.text===`(Gemini Agent: ${x})`)
        console.log('4/4 BRIDGE_ERROR: '+(reason||'응답 처리 오류. 비서 화면에서 테스트가 전송되었는지 확인하세요.'))
      }else console.log('4/4 UNEXPECTED_REPLY: 응답은 도착했지만 테스트 문구와 다릅니다. 답변 내용은 출력하지 않습니다.')
      throw new Error('왕복 시험의 완료 조건을 충족하지 못했습니다.')
    }
    if(Date.now()-lastProgress>=15000){console.log('Gemini 답변 기다리는 중…');lastProgress=Date.now()}
    await sleep(1500)
  }
  throw new Error('시간 내 테스트 답변을 확인하지 못했습니다. 자동 재전송하지 않습니다.')
}
try{await main()}catch(e){console.error(e.message);process.exitCode=1}finally{await stop()}
