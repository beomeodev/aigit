// Codex subprocess contract: no raw stderr, prompt, credentials, or paths in diagnostics.
// The subscription guard remains mandatory; failed executions are never replayed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {subscriptionEnv,codexSubscriptionConfig,verifySubscription,subscriptionFailureReason} from './subscription-guard.mjs'

export function codexExecFailure(result) {
 if(result.timeout)return 'exec_timeout'
 if(result.spawnFailed)return 'cli_spawn_failed'
 if(result.inputFailed)return 'stdin_failed'
 if(result.overflow)return 'output_limit'
 const s=String(result.stderr||'')
 if(/(?:unauthorized|authentication failed|not logged in|token (?:expired|revoked)|\b401\b)/i.test(s))return 'auth_failed'
 if(/(?:rate.limit|usage limit|quota exceeded|\b429\b)/i.test(s))return 'rate_limited'
 if(/(?:model.{0,100}(?:not supported|not available|not found)|unsupported model)/i.test(s))return 'model_unavailable'
 if(/(?:error loading config|invalid configuration|failed to parse|unknown (?:argument|option)|unexpected argument)/i.test(s))return 'config_invalid'
 if(/(?:sandbox|permission denied|operation not permitted)/i.test(s))return 'permission_denied'
 if(/(?:connection refused|network error|failed to connect|tls|certificate|dns|stream disconnected)/i.test(s))return 'network_failed'
 return 'exec_failed'
}
function failed(reason,stage){return {error:'Codex '+stage+' 실패 ('+reason+'; 자동 재실행하지 않음)',diagnostic:{stage,reason}}}
export function runCodexProcess(bin,args,{input,env,timeout=15*60e3}={}){
 return new Promise(resolve=>{
  let p
  try{p=spawn(bin,args,{env,cwd:os.tmpdir(),stdio:['pipe','pipe','pipe'],windowsHide:true})}catch{return resolve({spawnFailed:true})}
  let stderr='',total=0,done=false,reason={}
  const finish=result=>{if(done)return;done=true;clearTimeout(timer);resolve(result)}
  const stop=why=>{if(Object.keys(reason).length)return;reason=why;try{p.kill('SIGKILL')}catch{}}
  const timer=setTimeout(()=>stop({timeout:true}),timeout)
  p.stdout.on('data',b=>{total+=b.length;if(total>4_000_000)stop({overflow:true})})
  p.stderr.on('data',b=>{total+=b.length;stderr=(stderr+b.toString()).slice(-24000);if(total>4_000_000)stop({overflow:true})})
  p.stdin.on('error',()=>stop({inputFailed:true}))
  p.on('error',()=>finish({spawnFailed:true}))
  p.on('close',code=>finish({code,stderr,...reason}))
  p.stdin.end(input)
 })
}
export async function runCodexBridge(bin,prompt,{verify=verifySubscription,run=runCodexProcess,env=subscriptionEnv(),timeout}={}){
 try{await verify('codex',bin,env)}catch(e){return failed(subscriptionFailureReason(e),'subscription')}
 let dir
 try{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'crown-codex-'))
  fs.chmodSync(dir,0o700)
  const output=path.join(dir,'reply.txt')
  const result=await run(bin,[...codexSubscriptionConfig(),'exec','--skip-git-repo-check','-o',output,'-'],{input:prompt,env,timeout})
  if(result.code!==0||result.timeout||result.spawnFailed||result.inputFailed||result.overflow)return failed(codexExecFailure(result),'exec')
  let text=''
  try{const st=fs.lstatSync(output);if(st.isFile()&&st.size<=1000000)text=fs.readFileSync(output,'utf8').trim()}catch{}
  // The final-message file is the declared response; never mistake progress for success.
  return text?{text}:{...failed('no_final_message','exec')}
 }catch{return failed('local_io_failed','exec')}
 finally{if(dir)try{fs.rmSync(dir,{recursive:true,force:true})}catch{}}
}
