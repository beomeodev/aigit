// Official Codex app-server read-only account/rateLimits/read (stdio JSONL).
// No API credentials read, no model turn, no reset/purchase/login RPC, no raw account data logged.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawn,execFile} from 'node:child_process'
import readline from 'node:readline'
export function codexWindows(result, now=Date.now()) {
  if(!result||typeof result!=='object')throw Error('Codex 한도 데이터 없음')
  const multi=result.rateLimitsByLimitId, buckets=multi&&typeof multi==='object'&&!Array.isArray(multi)&&Object.keys(multi).length ? Object.entries(multi) : [['codex',result.rateLimits]]
  const windows=[]
  for(const [id,bucket] of buckets) {
    if(!bucket||typeof bucket!=='object'||!/^[-a-zA-Z0-9_.]{1,70}$/.test(id))throw Error('Codex 한도 그룹 형식을 확인하지 못했습니다.')
    let count=0
    for(const key of ['primary','secondary']) {
      const w=bucket[key];if(w==null)continue
      if(typeof w.usedPercent!=='number'||!Number.isFinite(w.usedPercent)||w.usedPercent<0||w.usedPercent>100||w.resetsAt!=null&&(!Number.isSafeInteger(w.resetsAt)||w.resetsAt<=0||!Number.isSafeInteger(w.resetsAt*1000)))throw Error('Codex 한도 구간 형식을 확인하지 못했습니다.')
      windows.push({label:id+'/'+key+(Number.isSafeInteger(w.windowDurationMins)&&w.windowDurationMins>0?' '+w.windowDurationMins+'min':''),remaining:100-w.usedPercent,resetAt:w.resetsAt==null?null:w.resetsAt*1000,observedAt:now,source:'codex-rpc',denied:result.ordinaryUsageAllowed===false||!!bucket.rateLimitReachedType});count++
    }
    if(!count)throw Error('Codex 한도 구간 없음')
  }
  if(!windows.length||windows.length>50)throw Error('Codex 한도 데이터 없음')
  return windows
}
function findBin(name) {
  const dirs=[path.join(os.homedir(),'.local','bin'),...(process.env.PATH||'').split(path.delimiter),'/opt/homebrew/bin','/usr/local/bin']
  for(const dir of dirs.filter(Boolean)) { const f=path.resolve(dir,process.platform==='win32'?name+'.exe':name);try{fs.accessSync(f,fs.constants.X_OK);if(fs.statSync(f).isFile())return f}catch{} }
  throw Error(name+' 실행 파일을 찾을 수 없습니다.')
}
// Official machine-readable quota command, local terminal inspection ONLY until real schema is verified.
export function inspectAntigravity({bin,timeout=20000}={}) {
  const exe=bin||findBin('agy')
  return new Promise((resolve,reject)=>execFile(exe,['usage','--json'],{cwd:os.tmpdir(),timeout,maxBuffer:512*1024,windowsHide:true,encoding:'utf8'},(error,stdout)=>{
    if(error)return reject(Error('Antigravity 한도 조회 실패; 로그인·CLI 버전을 확인하세요.'))
    try {const data=JSON.parse(stdout);if(!data||typeof data!=='object')throw Error();resolve(data)}catch{reject(Error('Antigravity JSON 형식을 확인하지 못했습니다. 자동 사용량 환산은 하지 않습니다.'))}
  }))
}
// Strict execution gate: no inference of included allowance from percentages alone.
export function assertCodexSubscription(result) {
  if(result?.ordinaryUsageAllowed!==true)throw Error('Codex 기본 제공량 사용 가능 여부 미확인 또는 소진')
  const buckets=[result.rateLimits,...Object.values(result.rateLimitsByLimitId||{})]
  for(const bucket of buckets) {
    if(!bucket||bucket.rateLimitReachedType||bucket.spendControlReached)throw Error('Codex 구독 한도 차단')
    // Missing credit information is not evidence of zero paid credits.
    if(bucket.credits?.hasCredits!==false||bucket.credits?.unlimited!==false)throw Error('Codex 추가 크레딧 없음 미확인')
    const own=codexWindows({rateLimits:bucket})
    if(own.some(w=>w.denied||w.remaining<=0))throw Error('Codex 구독 한도 소진')
  }
  const windows=codexWindows(result)
  if(windows.some(w=>w.denied||w.remaining<=0))throw Error('Codex 구독 한도 소진')
}
export async function readCodexQuota({bin,timeout=15000,now=Date.now,env,config=[],subscriptionOnly=false,onObservation}={}) {
  const exe=bin||findBin('codex')
  return new Promise((resolve,reject)=>{
    const p=spawn(exe,[...config,'app-server'],{cwd:os.tmpdir(),env,stdio:['pipe','pipe','ignore'],windowsHide:true}),rl=readline.createInterface({input:p.stdout,crlfDelay:Infinity})
    let done=false,stage=0,total=0
    const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);rl.close();p.stdin.destroy();p.kill();error?reject(error):resolve(value)}
    const timer=setTimeout(()=>finish(Error('Codex 한도 조회 시간 초과')),timeout)
    const send=o=>{if(!done)p.stdin.write(JSON.stringify(o)+'\n')}
    p.stdin.on('error',()=>finish(Error('Codex RPC 연결 실패')));p.on('error',()=>finish(Error('Codex 실행 실패')));p.on('exit',()=>finish(Error('Codex 한도 응답 없이 종료됨')))
    p.stdout.on('data',b=>{total+=b.length;if(total>1_000_000)finish(Error('Codex RPC 응답 크기 초과'))})
    rl.on('line',line=>{
      if(done)return
      let m;try{m=JSON.parse(line)}catch{return}
      if(!m||typeof m!=='object')return
      if(m.id===0&&stage===0){if(!m.result||m.error)return finish(Error('Codex RPC 초기화 실패'));stage=1;send({method:'initialized',params:{}});if(subscriptionOnly)send({id:2,method:'account/read',params:{refreshToken:false}});else send({id:1,method:'account/rateLimits/read'});return}
      if(m.id===2&&stage===1&&subscriptionOnly){
        const a=m.result?.account
        if(m.error||a?.type!=='chatgpt'||!['plus','pro','prolite','promax','go'].includes(a.planType)||m.result.requiresOpenaiAuth!==true)return finish(Error('Codex 개인 구독 계정 미확인'))
        stage=2;send({id:1,method:'account/rateLimits/read'});return
      }
      if(m.id===1&&stage===(subscriptionOnly?2:1)){if(m.error||!m.result)return finish(Error('Codex 한도 조회 실패; 로그인 및 버전 확인 필요'));try{const windows=codexWindows(m.result,now());if(subscriptionOnly){onObservation?.(windows);assertCodexSubscription(m.result)}finish(null,windows)}catch(e){finish(e)}}
    })
    send({id:0,method:'initialize',params:{clientInfo:{name:'crown_local',title:'CROWN Local',version:'0.1.0'}}})
  })
}
