import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {runCodexBridge,runCodexProcess,codexExecFailure} from '../codex-bridge-run.mjs'
test('subscription failure never runs an agent turn',async()=>{
 let calls=0
 const r=await runCodexBridge('/fake','private prompt',{verify:async()=>{throw Error('Codex 추가 크레딧 없음 미확인 private@email')},run:async()=>{calls++}})
 assert.equal(calls,0);assert.equal(r.diagnostic.reason,'paid_credits_unconfirmed');assert.doesNotMatch(JSON.stringify(r),/private/)
})
test('Codex sends complete prompt via stdin, exact final file, no API credential inheritance',async()=>{
 const prompt='first\n" second; $HOME'
 let calls=0,output
 const r=await runCodexBridge('/fake',prompt,{verify:async()=>{},run:async(bin,args,opts)=>{
  calls++;assert.equal(args.at(-1),'-');assert.equal(opts.input,prompt);assert.ok(!args.includes(prompt));assert.equal(opts.env.OPENAI_API_KEY,undefined)
  assert.ok(args.includes('openai_base_url="https://chatgpt.com/backend-api/codex"'));assert.ok(!args.some(v=>v.includes('api.openai.com/v1')))
  output=args[args.indexOf('-o')+1];fs.writeFileSync(output,'final answer')
  return {code:0,stderr:'secret progress'}
 }})
 assert.equal(calls,1);assert.deepEqual(r,{text:'final answer'});assert.equal(fs.existsSync(output),false)
})
test('nonzero exit is never replayed, even if it wrote a final file',async()=>{
 let calls=0
 const r=await runCodexBridge('/fake','prompt',{verify:async()=>{},run:async(bin,args)=>{
  calls++;fs.writeFileSync(args[args.indexOf('-o')+1],'not verified')
  return {code:1,stderr:'model gpt-private not supported for private@gmail.com'}
 }})
 assert.equal(calls,1);assert.equal(r.diagnostic.reason,'model_unavailable');assert.doesNotMatch(JSON.stringify(r),/gpt-private|gmail|not verified/)
})
test('missing final file is not misclassified as verified reply',async()=>{
 const r=await runCodexBridge('/fake','prompt',{verify:async()=>{},run:async()=>({code:0,stderr:'progress'})})
 assert.equal(r.diagnostic.reason,'no_final_message')
})
test('subprocess reads complete stdin; timeout terminates before return; fixed reason codes',async()=>{
 const r=await runCodexProcess(process.execPath,['-e','let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{if(s!=="a\\nb")process.exit(9)})'],{input:'a\nb',timeout:2000})
 assert.equal(r.code,0)
 const timed=await runCodexProcess(process.execPath,['-e','setInterval(()=>{},1000)'],{input:'x',timeout:100})
 assert.equal(codexExecFailure(timed),'exec_timeout')
})
