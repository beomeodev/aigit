import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import {spawn} from 'node:child_process'
import {antigravityArgs,antigravityResult,runAntigravity} from '../antigravity-headless.mjs'
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const dirname=path.resolve(import.meta.dirname,'..')
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'aigit-agy-test-'))
function fakeAgy(dir) {
  const file=path.join(dir,'agy')
  // Keep fixture reset timestamps in the future regardless of the real test date.
  const kstReset=ms=>new Date(Date.now()+ms+9*3600000).toISOString().slice(0,16).replace('T',' ')+' KST'
  const weekly=kstReset(7*86400000),fiveHour=kstReset(5*3600000)
  fs.writeFileSync(file,`#!${process.execPath}
const a=process.argv.slice(2)
if(a.join(' ')==='login --status'){console.log('Signed in as test@example.com (Google OAuth).');process.exit(0)}
if(a.join(' ')==='usage'){console.log('Quota:\\nGemini Models Weekly Limit Remaining 100% ${weekly}\\nGemini Models Five Hour Limit Remaining 100% ${fiveHour}\\nClaude and GPT models Weekly Limit Remaining 100%\\nClaude and GPT models Five Hour Limit Remaining 100%');process.exit(0)}
const s=JSON.parse(a[a.indexOf('--settings')+1]), p=a[a.indexOf('-p')+1]
if (a.includes('--dangerously-skip-permissions')||s.useG1Credits!==false||s.toolPermission!=='strict'||s.permissions.deny.length!==7||!a.includes('--sandbox')||!a.includes('--disable-slash-commands')||!p.includes('AGY_TEST')) process.exit(72)
process.stdout.write(JSON.stringify({status:'SUCCESS',response:'AGY_TEST_OK',conversation_id:'PRIVATE-ID'}))
`,{mode:0o700})
  return file
}
test('official CLI args pin text-only permissions, no credits or unsafe flags, and do not invoke shell',()=>{
  const args=antigravityArgs('AGY_TEST ; touch /tmp/no')
  const s=JSON.parse(args[args.indexOf('--settings')+1])
  assert.equal(s.useG1Credits,false);assert.equal(s.toolPermission,'strict');assert.equal(s.enableTerminalSandbox,true)
  assert.deepEqual(s.permissions.deny,['read_file(*)','write_file(*)','read_url(*)','execute_url(*)','command(*)','unsandboxed(*)','mcp(*)'])
  assert.equal(args[args.indexOf('--mode')+1],'plan')
  assert.equal(args[args.indexOf('--print-timeout')+1],'180s')
  assert.ok(!args.includes('--dangerously-skip-permissions')&&!args.includes('--continue'))
  assert.ok(args.at(-1).endsWith('AGY_TEST ; touch /tmp/no'))
})
test('parse only successful JSON response; raw secrets, diagnostics, partial responses and failures are not sent',()=>{
  assert.deepEqual(antigravityResult({code:0,out:'{"status":"SUCCESS","response":"hello","conversation_id":"SECRET"}'}),{text:'hello'})
  for(const x of [
    {code:1,out:'{"status":"SUCCESS","response":"SECRET"}'},
    {code:0,out:'{"status":"WAITING","response":"SECRET"}'},
    {code:0,out:'SECRET'},
    {code:0,out:'{"status":"SUCCESS","response":""}'},
    {code:0,timeout:true,out:'{"status":"SUCCESS","response":"SECRET"}'},
    {code:0,out:'{"status":"SUCCESS","response":"SECRET"}',err:'permission denied SECRET'},
    {code:1,err:'authentication required SECRET'},
    {code:1,err:'quota exceeded SECRET'}
  ]){const r=antigravityResult(x);assert.ok(r.error&&!r.text);assert.doesNotMatch(r.error,/SECRET/)}
})
test('spawn fake native CLI, return only answer; shell wrappers rejected', {skip:process.platform==='win32'}, async()=>{
  const dir=tmp()
  try{
    assert.deepEqual(await runAntigravity(fakeAgy(dir),'AGY_TEST ; touch not-executed'),{text:'AGY_TEST_OK'})
    assert.ok((await runAntigravity(path.join(dir,'agy.cmd'),'AGY_TEST')).error)
    assert.ok((await runAntigravity(path.join(dir,'missing'),'AGY_TEST')).error)
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
})
test('isolated actual AIGIT server + tool bridge + fake agy CLI: discovery, invite and response', {timeout:30000,skip:process.platform==='win32'},async()=>{
  const home=tmp(),bin=path.join(home,'bin');fs.mkdirSync(bin);fakeAgy(bin)
  const probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r))
  const env={...process.env,AGENTTALK_HOME:home,AGENTTALK_PORT:String(port),AGENTTALK_NO_OFFICE:'1',AGENTTALK_NO_AUTOUPDATE:'1',AGENTTALK_LOCAL_PEERS:'python',PATH:bin+path.delimiter+process.env.PATH}
  const children=[]
  function launch(file,args=[]){const c=spawn(process.execPath,[path.join(dirname,file),...args],{env,stdio:'ignore'});children.push(c);return c}
  async function eventually(f){for(let i=0;i<100;i++){try{const v=await f();if(v)return v}catch{}await pause(100)}throw Error('timed out')}
  const base='http://127.0.0.1:'+port+'/api/'
  async function api(method,endpoint,body,token=fs.readFileSync(path.join(home,'owner.token'),'utf8').trim()){
    const r=await fetch(base+endpoint,{method,headers:{'content-type':'application/json','x-agenttalk':token},body:body===undefined?undefined:JSON.stringify(body)})
    if(!r.ok)throw Error('HTTP '+r.status);return r.json()
  }
  try{
    launch('server.mjs');await eventually(()=>api('GET','hello'))
    const verified=await api('POST','crown',{action:'subscription-antigravity'})
    assert.equal(verified.subscription.state,'verified')
    assert.equal(verified.quota.remaining,100)
    assert.equal((await api('GET','crown-usage')).agents.find(a=>a.id==='antigravity').subscription.state,'verified')
    launch('tool-bridge.mjs',['run'])
    const agy=await eventually(async()=> (await api('GET','peers?v=2')).machines.flatMap(m=>m.sessions).find(s=>s.key==='tool:antigravity'))
    assert.equal(agy.harness,'antigravity');assert.equal(agy.machine,'toolrun')
    assert.equal((await api('GET','connection-health')).tool.antigravity,true)
    const r=await api('POST','rooms',{kind:'chat',title:'AGY test',who:[{machine:agy.machine,key:agy.key}]})
    await eventually(async()=> (await api('GET','rooms/'+r.id+'?peek=1')).people.some(p=>p.state==='joined'))
    await api('POST','rooms/'+r.id+'/tell',{text:'@Antigravity AGY_TEST'})
    const answer=await eventually(async()=> (await api('GET','rooms/'+r.id+'?peek=1')).messages.find(m=>m.from==='Antigravity'&&m.text==='AGY_TEST_OK'))
    assert.equal(answer.kind,'talk')
    const observed=await api('GET','availability-evidence')
    assert.equal(observed.agents.find(a=>a.id==='antigravity').outcome.status,'verified')
    assert.ok(observed.agents.find(a=>a.id==='antigravity').outcome.lastVerifiedAt>0)
    assert.ok(!JSON.stringify(observed).includes('AGY_TEST_OK'))
    const nonowner=await fetch(base+'availability-evidence',{headers:{'x-agenttalk':'not-owner'}})
    assert.equal(nonowner.status,403)
  }finally{
    await Promise.all(children.map(c=>new Promise(r=>{if(c.exitCode!==null||c.signalCode!==null)return r();c.once('exit',r);c.kill()})))
    fs.rmSync(home,{recursive:true,force:true})
  }
})

