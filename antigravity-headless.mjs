// Official agy one-shot text adapter for AIGIT room replies.
// No paid credit fallback, global config mutations, shell, login automation,
// tool approval or reuse of a user's existing Antigravity conversation.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {subscriptionEnv,verifySubscription} from './subscription-guard.mjs'

const DENY = ['read_file','write_file','read_url','execute_url','command','unsandboxed','mcp'].map(x=>x+'(*)')
const LIMIT = 1024*1024
export function antigravityArgs(prompt) {
  return ['--mode','plan','--sandbox','--disable-slash-commands','--settings',JSON.stringify({
    toolPermission:'strict',enableTerminalSandbox:true,useG1Credits:false,
    permissions:{allow:[],ask:[],deny:DENY}
  }),'--output-format','json','--print-timeout','180s','-p',
    '텍스트 답변만 작성하세요. 파일, 외부 앱, 도구, 쉘 또는 MCP 사용은 금지합니다.\n\n'+prompt]
}
export function antigravityResult({code,out='',err='',timeout=false,overflow=false}) {
  if(timeout)return {error:'응답 시간 초과 (자동 재실행하지 않음)'}
  if(overflow)return {error:'출력 한도 초과'}
  let j
  try{j=JSON.parse(out)}catch{}
  // Do not expose stderr, raw JSON metadata, account IDs or errors to the room.
  const diagnostic=err+'\n'+(typeof j?.error==='string'?j.error:'')
  if(/authentication required|not authenticated|sign in|login required|unauthenticated/i.test(diagnostic))return {error:'터미널 agy에서 로그인 확인 필요'}
  if(/quota exceeded|quota exhausted|rate limit|resource_exhausted|insufficient credits/i.test(diagnostic))return {error:'사용 한도 확인 필요'}
  if(/permission denied|permission required|soft.denied|blocked by|denied by|requires approval|tool .* denied/i.test(diagnostic))return {error:'도구 권한 제한으로 중단 (텍스트 답변만 지원)'}
  if(code!==0||j?.status!=='SUCCESS'||typeof j.response!=='string'||!j.response.trim())return {error:'CLI 응답 실패 또는 미확인 형식 (자동 재실행하지 않음)'}
  return {text:j.response.trim()}
}
export async function runAntigravity(bin,prompt,{timeoutMs=200000}={}) {
  if(!path.isAbsolute(bin)||/\.(cmd|bat)$/i.test(bin))return {error:'네이티브 agy 실행 파일 필요'}
  const env=subscriptionEnv()
  try{await verifySubscription('antigravity',bin,env)}catch(e){return {error:e.message}}
  let cwd
  try{
    cwd=fs.mkdtempSync(path.join(os.tmpdir(),'aigit-agy-'))
    const result=await new Promise(resolve=>{
      let child
      try{child=spawn(bin,antigravityArgs(prompt),{cwd,env,stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true})}catch{return resolve({code:-1})}
      let out='',err='',bytes=0,timeout=false,overflow=false
      const stop=()=>{try{child.kill('SIGKILL')}catch{}}
      const timer=setTimeout(()=>{timeout=true;stop()},timeoutMs)
      child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8')
      function append(kind,s){
        bytes+=Buffer.byteLength(s)
        if(bytes>LIMIT){overflow=true;stop();return}
        if(kind==='out')out+=s;else err+=s
      }
      child.stdout.on('data',s=>append('out',s));child.stderr.on('data',s=>append('err',s))
      child.on('error',()=>{clearTimeout(timer);resolve({code:-1})})
      child.on('close',code=>{clearTimeout(timer);resolve({code,out,err,timeout,overflow})})
    })
    return antigravityResult(result)
  }catch{return {error:'CLI 실행 환경 확인 필요'}}
  finally{if(cwd)try{fs.rmSync(cwd,{recursive:true,force:true})}catch{}}
}
