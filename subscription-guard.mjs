// F41: no model request on an unverified subscription route.
// All probes are read-only and run with the exact child environment/config used for turns.
import {execFile} from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import {readCodexQuota} from './crown-quota.mjs'

const SAFE_ENV = /^(?:PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|TMP|TEMP|LANG|LANGUAGE|LC_[A-Z_]+|TZ|TERM|NO_COLOR|SYSTEMROOT|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|XDG_CONFIG_HOME|XDG_DATA_HOME|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS|CODEX_HOME)$/i
export function subscriptionEnv(source=process.env) {
  return Object.fromEntries(Object.entries(source).filter(([k,v])=>SAFE_ENV.test(k)&&typeof v==='string'))
}
export const codexSubscriptionConfig = () => [
  '-c','forced_login_method="chatgpt"',
  '-c','model_provider="openai"',
  '-c','chatgpt_base_url="https://chatgpt.com/backend-api/"',
  // Explicitly pin the built-in provider to the ChatGPT subscription route.
  // The API URL override would take precedence over OAuth-based routing.
  '-c','openai_base_url="https://chatgpt.com/backend-api/codex"',
]
const native = bin => path.isAbsolute(bin)&&! /\.(?:cmd|bat)$/i.test(bin)
// agy logs a known nonfatal keyring-to-file fallback to stderr, including in launchd.
const agyKeyringFallback=/^W\d{4} \d{2}:\d{2}:\d{2}(?:\.\d+)?\s+\d+\s+composite_token_storage\.go:\d+\] Failed to load stored token from keyring, falling back to file: exit status \d+$/
function probe(bin,args,env,{agy=false}={}) {
  return new Promise((resolve,reject)=>execFile(bin,args,{env,cwd:os.tmpdir(),timeout:20000,maxBuffer:128*1024,windowsHide:true,encoding:'utf8'},(err,stdout,stderr)=>{
    if(err)return reject(Error('구독 인증/한도 조회 실패 (실행 차단)'))
    if(agy){
      // Never treat stderr as an authentication success or suppress unknown diagnostics.
      if(stderr.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).some(l=>!agyKeyringFallback.test(l)))return reject(Error('Antigravity 인증/한도 조회 경고 미확인 (실행 차단)'))
      return resolve(stdout.trim())
    }
    resolve((stdout+'\n'+stderr).trim())
  }))
}
export function antigravityWindows(output,observedAt=Date.now()) {
  const lines=output.trim().split(/\r?\n/)
  const human=lines[0]?.trim()==='Quota:'
  if(human)lines.shift()
  const expected=new Set(['Gemini Models|Weekly','Gemini Models|Five Hour','Claude and GPT models|Weekly','Claude and GPT models|Five Hour'])
  const windows=[]
  for(const line of lines.filter(l=>l.trim())) {
    const m=human
      ? line.trim().match(/^(Gemini Models|Claude and GPT models)\s+(Weekly|Five Hour) Limit Remaining\s+(\d{1,3}(?:\.\d+)?)%\s*(?:(\d{4}-\d{2}-\d{2} \d{2}:\d{2} KST))?$/)
      : line.match(/^(Gemini Models|Claude and GPT models)\t(Weekly|Five Hour) Limit Remaining\t(\d{1,3}(?:\.\d+)?)%(?:\t(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?)?$/)
    if(!m||!expected.delete(m[1]+'|'+m[2])||Number(m[3])>100)throw Error('Antigravity 한도 형식 미확인')
    const resetAt=m[4]?Date.parse(human?m[4].replace(' ','T').replace(' KST',':00+09:00'):m[4]):null
    if(resetAt!==null&&!Number.isSafeInteger(resetAt))throw Error('Antigravity 한도 초기화 시각 미확인')
    windows.push({label:m[1]+' / '+m[2],remaining:Number(m[3]),resetAt,observedAt,source:'agy-usage',denied:Number(m[3])===0})
  }
  if(expected.size)throw Error('Antigravity 한도 일부 미확인')
  return windows
}
export async function verifySubscription(provider,bin,env=subscriptionEnv(),{observe=false,onObservation}={}) {
  if(!native(bin))throw Error('구독 검증 가능한 네이티브 CLI 필요')
  if(provider==='codex') {
    const config=codexSubscriptionConfig()
    const login=await probe(bin,[...config,'login','status'],env)
    if(login!=='Logged in using ChatGPT')throw Error('Codex ChatGPT 구독 인증 미확인')
    return readCodexQuota({bin,env,config,subscriptionOnly:true,onObservation})
  }
  if(provider==='antigravity') {
    const login=await probe(bin,['login','--status'],env,{agy:true})
    if(!/^Signed in as [^\s()]+ \(Google OAuth\)\.$/.test(login))throw Error('Antigravity Google OAuth 인증 미확인')
    const windows=antigravityWindows(await probe(bin,['usage'],env,{agy:true}))
    onObservation?.(windows)
    if(!observe&&windows.some(w=>w.remaining<=0))throw Error('Antigravity 구독 한도 소진')
    return windows
  }
  throw Error('구독 인증 미지원')
}

// Fixed diagnostic codes only: never propagate login text, email, paths, or RPC data.
export function subscriptionFailureReason(error,hasCli=true){
  if(!hasCli)return 'cli_missing'
  const m=typeof error?.message==='string'?error.message:''
  if(/추가 크레딧/.test(m))return 'paid_credits_unconfirmed'
  if(/기본 제공량/.test(m))return 'included_usage_unconfirmed'
  if(/한도 소진/.test(m))return 'quota_exhausted'
  if(/한도 차단/.test(m))return 'quota_blocked'
  if(/개인 구독 계정/.test(m))return 'account_unconfirmed'
  if(/OAuth 인증|ChatGPT 구독 인증/.test(m))return 'login_unconfirmed'
  if(/형식|일부 미확인|초기화 시각/.test(m))return 'quota_format_unconfirmed'
  if(/경고 미확인/.test(m))return 'cli_warning'
  return 'probe_failed'
}
