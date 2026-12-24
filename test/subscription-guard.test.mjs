import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {subscriptionEnv,antigravityWindows,codexSubscriptionConfig,verifySubscription} from '../subscription-guard.mjs'
import {assertCodexSubscription} from '../crown-quota.mjs'
import {runAntigravity} from '../antigravity-headless.mjs'

const quota='Quota:\nGemini Models Weekly Limit Remaining 100% 2026-12-26 18:13 KST\nGemini Models Five Hour Limit Remaining 25% 2026-12-21 00:35 KST\nClaude and GPT models Weekly Limit Remaining 100%\nClaude and GPT models Five Hour Limit Remaining 100%'
const base=()=>({ordinaryUsageAllowed:true,rateLimits:{limitId:'codex',credits:{hasCredits:false,unlimited:false},primary:{usedPercent:10},secondary:{usedPercent:20}}})
test('only explicit non-credential environment variables survive',()=>{
  assert.deepEqual(subscriptionEnv({PATH:'/bin',HOME:'/home/user',OPENAI_API_KEY:'secret',GEMINI_API_KEY:'secret',GOOGLE_API_KEY:'secret',OPENAI_BASE_URL:'https://elsewhere',ANTHROPIC_API_KEY:'secret',CUSTOM_KEY:'secret'}),{PATH:'/bin',HOME:'/home/user'})
  assert.ok(codexSubscriptionConfig().includes('forced_login_method="chatgpt"'))
  assert.ok(codexSubscriptionConfig().includes('model_provider="openai"'))
  assert.ok(codexSubscriptionConfig().includes('openai_base_url="https://chatgpt.com/backend-api/codex"'))
  assert.ok(!codexSubscriptionConfig().some(v=>v.includes('api.openai.com/v1')))
})
test('agy quota parser verifies all four observed rows; no fabricated unknowns',()=>{
  assert.deepEqual(antigravityWindows(quota).map(x=>x.remaining),[100,25,100,100])
  for(const text of [quota.replace('25%','102%'),quota.split('\n').slice(0,-1).join('\n'),quota+'\nunknown 100%',quota.replace('25%','unknown')])assert.throws(()=>antigravityWindows(text))
})
test('Codex gate requires backend allowance, explicit zero paid credit, and every window remaining',()=>{
  assert.doesNotThrow(()=>assertCodexSubscription(base()))
  for(const mutate of [
    r=>delete r.ordinaryUsageAllowed,r=>r.ordinaryUsageAllowed=false,
    r=>delete r.rateLimits.credits,r=>r.rateLimits.credits.hasCredits=true,
    r=>r.rateLimits.credits.unlimited=true,r=>r.rateLimits.primary.usedPercent=100,
    r=>r.rateLimits.rateLimitReachedType='rate_limit_reached',
    r=>r.rateLimitsByLimitId={codex:{...r.rateLimits,primary:{usedPercent:100}}}
  ]){const r=base();mutate(r);assert.throws(()=>assertCodexSubscription(r))}
})
function fake(t,code) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'subscription-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const bin=path.join(dir,'fake-cli')
  fs.writeFileSync(bin,'#!'+process.execPath+'\n'+code,{mode:0o700})
  return {bin,dir}
}
test('agy preflight blocks API auth, exhausted or malformed quota before any model call', {skip:process.platform==='win32'},async t=>{
  for(const [login,usage,allowed] of [
    ['Signed in as user@example.com (Google OAuth).',quota,true],
    ['Signed in using API key.',quota,false],
    ['Signed in as user@example.com (Google OAuth).',quota.replace('25%','0%'),false],
    ['Signed in as user@example.com (Google OAuth).','unknown',false]
  ]){
    const {bin,dir}=fake(t,`const fs=require('node:fs'),path=require('node:path'),a=process.argv.slice(2);if(a[0]==='login')console.log(${JSON.stringify(login)});else if(a[0]==='usage')console.log(${JSON.stringify(usage)});else {fs.writeFileSync(path.join(__dirname,'model-called'),'yes');console.log(JSON.stringify({status:'SUCCESS',response:'OK'}))}`)
    const r=await runAntigravity(bin,'TEST')
    assert.equal(r.text==='OK',allowed)
    assert.equal(fs.existsSync(path.join(dir,'model-called')),allowed)
    if(!allowed)assert.ok(r.error)
  }
})
test('Codex real subprocess probe rejects API account and exhausted quota', {skip:process.platform==='win32'},async t=>{
  for(const [account,result,allowed] of [
    [{type:'chatgpt',planType:'plus'},base(),true],
    [{type:'apiKey'},base(),false],
    [{type:'chatgpt',planType:'plus'},{...base(),ordinaryUsageAllowed:false},false]
  ]){
    const {bin}=fake(t,`const a=process.argv.slice(2);if(!a.includes('forced_login_method="chatgpt"')||!a.includes('model_provider="openai"')||!a.includes('openai_base_url="https://chatgpt.com/backend-api/codex"')||process.env.OPENAI_API_KEY)process.exit(4);if(a.includes('login')){console.log('Logged in using ChatGPT');process.exit(0)};require('node:readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.id===0)console.log(JSON.stringify({id:0,result:{}}));if(m.id===2)console.log(JSON.stringify({id:2,result:{account:${JSON.stringify(account)},requiresOpenaiAuth:true}}));if(m.id===1)console.log(JSON.stringify({id:1,result:${JSON.stringify(result)}}))})`)
    const p=verifySubscription('codex',bin)
    if(allowed)assert.ok((await p).length)
    else await assert.rejects(p)
  }
})

test('agy ignores only the observed nonfatal keyring fallback on stderr; unknown warnings block', {skip:process.platform==='win32'},async t=>{
  const warning='W1220 19:59:12.500073       1 composite_token_storage.go:905] Failed to load stored token from keyring, falling back to file: exit status 36'
  for(const [diagnostic,allowed] of [[warning,true],['authentication invalid',false],[warning+'\nAPI key mode',false]]){
    const {bin}=fake(t,`const a=process.argv.slice(2);console.error(${JSON.stringify(diagnostic)});if(a[0]==='login')console.log('Signed in as fixture@example.com (Google OAuth).');else if(a[0]==='usage')console.log(${JSON.stringify(quota)});else process.exit(1)`)
    const p=verifySubscription('antigravity',bin)
    if(allowed)assert.equal((await p).length,4)
    else await assert.rejects(p)
  }
})

test('agy non-interactive TSV output (observed on Mac) handles UTC timestamps and blank resets',()=>{
  const tsv='Gemini Models\tWeekly Limit Remaining\t100%\t2026-12-26T09:13:02Z\nGemini Models\tFive Hour Limit Remaining\t100%\t2026-12-20T16:02:11Z\nClaude and GPT models\tWeekly Limit Remaining\t100%\t\nClaude and GPT models\tFive Hour Limit Remaining\t100%\t\n'
  const actual=antigravityWindows(tsv,123)
  assert.deepEqual(actual.map(w=>w.remaining),[100,100,100,100])
  assert.deepEqual(actual.map(w=>w.resetAt),[Date.parse('2026-12-26T09:13:02Z'),Date.parse('2026-12-20T16:02:11Z'),null,null])
  assert.ok(actual.every(w=>w.observedAt===123&&w.source==='agy-usage'))
  assert.throws(()=>antigravityWindows(tsv.replace('2026-12-26T09:13:02Z','invalid')))
  assert.throws(()=>antigravityWindows(tsv.replace('100%','101%')))
})
test('subscription diagnostics are fixed safe codes, not raw account or CLI data',async()=>{
 const {subscriptionFailureReason}=await import('../subscription-guard.mjs');
 assert.equal(subscriptionFailureReason(Error('Codex 추가 크레딧 없음 미확인')),'paid_credits_unconfirmed');
 assert.equal(subscriptionFailureReason(Error('Codex 기본 제공량 사용 가능 여부 미확인 또는 소진')),'included_usage_unconfirmed');
 assert.equal(subscriptionFailureReason(Error('private user@example.com token')),'probe_failed');
 assert.equal(subscriptionFailureReason(null,false),'cli_missing');
});

test('F41 blocked Codex guard still emits authenticated observation but never authorizes a model turn',{skip:process.platform==='win32'},async t=>{
 const result=base();delete result.rateLimits.credits;
 const {bin}=fake(t,`const a=process.argv.slice(2);if(a.includes('login')){console.log('Logged in using ChatGPT');process.exit(0)};require('node:readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.id===0)console.log(JSON.stringify({id:0,result:{}}));if(m.id===2)console.log(JSON.stringify({id:2,result:{account:{type:'chatgpt',planType:'plus'},requiresOpenaiAuth:true}}));if(m.id===1)console.log(JSON.stringify({id:1,result:${JSON.stringify(result)}}))})`);
 let observed;
 await assert.rejects(verifySubscription('codex',bin,undefined,{onObservation:rows=>{observed=rows}}),/추가 크레딧/);
 assert.deepEqual(observed.map(w=>w.remaining),[90,80]);
});
