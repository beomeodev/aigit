import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import {spawn} from 'node:child_process'
import {crownCore,taskMessage} from '../crown-core.mjs'
import {codexWindows,readCodexQuota,inspectAntigravity} from '../crown-quota.mjs'
import * as R from '../room.mjs'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const peers=[{id:'local',sessions:[{machine:'gemini-agent',key:'gemini-agent:personal',name:'Gemini Agent',harness:'gemini-agent',status:'idle'},{machine:'toolrun',key:'tool:codex',name:'Codex',harness:'codex',status:'idle'},{machine:'web',key:'web:bird',name:'버드 (웹)',harness:'bird',status:'idle'},{machine:'aside',key:'aside:new',name:'Aside',harness:'aside',status:'idle'},{machine:'muse',key:'muse:one',name:'Muse',harness:'muse',status:'resting'}]}]
function fixture(t,fail=false){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'crown-unit-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const file=path.join(home,'crown.json'),rooms=new Map();let at=Date.parse('2026-12-19T12:00:00Z'),posts=0
  const opts={file,rooms,now:()=>at,dispatch:{reserve(x,id){const r=id?rooms.get(id):R.newChat({who:[{name:x.name,machine:x.machine,harness:x.harness}]});r.ready=true;return{room:r,person:r.people[0]}},post({room:r},task,text){posts++;if(fail)throw Error('disk offline');R.chatTell(r,text);r.messages.at(-1).crownTask=task.id;rooms.set(r.id,r)}}}
  const c=crownCore(opts);return{c,rooms,file,opts,now:()=>at,advance:n=>at+=n,posts:()=>posts,agent:id=>c.snapshot(peers).agents.find(a=>a.id===id)}
}
test('registry separates providers, web presence is manual, Aside excluded and absent/idle distinct',t=>{
  const {c,agent}=fixture(t);assert.equal(c.snapshot(peers).agents.length,7);assert.equal(agent('bird').targets[0].status,'manual');assert.equal(agent('muse').targets[0].status,'unverified');assert.equal(agent('antigravity').targets.length,0);assert.equal(agent('codex').pool,'openai-chat-codex');assert.equal(agent('gemini-agent').quota.state,'unknown');assert.ok(!JSON.stringify(c.snapshot(peers)).includes('aside:new'))
})
test('quota ranks ready known over unknown, uses smallest fresh window, blocks exhausted & no inferred reset',t=>{
  const {c,agent,now,advance}=fixture(t);c.quota({pool:'openai-chat-codex',label:'5h',remaining:90,resetAt:now()+120000});c.quota({pool:'openai-chat-codex',label:'weekly',remaining:20});const task=c.create({category:'review',text:'draft only'},peers);assert.equal(task.recommendations[0].provider,'codex');assert.equal(agent('codex').quota.remaining,20)
  c.quota({pool:'openai-chat-codex',label:'weekly',remaining:0});assert.equal(agent('codex').quota.state,'exhausted');assert.ok(!c.plan(task.id,peers).recommendations.some(e=>e.provider==='codex'));advance(31*60000);assert.equal(agent('codex').quota.state,'stale');assert.equal(agent('codex').quota.remaining,null)
})
test('unknown quota requires explicit consent; draft does not send; duplicate dispatch and concurrent provider jobs prevented',t=>{
  const {c,posts,agent}=fixture(t);const a=c.create({category:'research',text:'research only'},peers),target=agent('gemini-agent').targets[0].id;assert.equal(posts(),0);assert.throws(()=>c.send({id:a.id,target},peers),/한도/);assert.equal(posts(),0)
  const d=c.send({id:a.id,target,allowUnknown:true},peers);assert.equal(d.state,'awaiting-reply');assert.equal(posts(),1);assert.throws(()=>c.send({id:a.id,target,allowUnknown:true},peers),/재전송/);const b=c.create({category:'research',text:'another'},peers);assert.throws(()=>c.send({id:b.id,target,allowUnknown:true},peers),/배정/);assert.equal(posts(),1)
})
test('exact participant and marker correlation; replying is not completion, owner review required; persisted on restart',t=>{
  const {c,rooms,opts,agent,file}=fixture(t);const a=c.create({category:'draft',text:'draft only'},peers),target=agent('gemini-agent').targets[0].id;const d=c.send({id:a.id,target,allowUnknown:true},peers);const r=rooms.get(d.target.room),p=r.people[0]
  assert.match(r.messages[0].text,/외부 발송/);assert.throws(()=>c.review({id:a.id,verdict:'accept'}),/검수/)
  R.post(r,'Other',a.id+' RESULT\nwrong','talk','different');R.post(r,p.name,'unrelated','talk',p.id);assert.equal(c.show(a.id).state,'awaiting-reply')
  R.post(r,p.name,a.id+' RESULT\nverified draft','talk',p.id);assert.equal(c.show(a.id).state,'awaiting-review');assert.match(c.show(a.id).result,/verified draft/)
  const restarted=crownCore(opts);assert.equal(restarted.review({id:a.id,verdict:'accept'}).state,'completed');assert.equal(c.show(a.id).state,'completed');assert.equal(fs.statSync(file).mode&0o777,0o600)
})
test('unmarked, old or later owner-turn answers not falsely completed; timeout/blocked/uncertain',t=>{
  const {c,rooms,agent,advance}=fixture(t);const a=c.create({category:'general',text:'question'},peers),target=agent('gemini-agent').targets[0].id;const d=c.send({id:a.id,target,allowUnknown:true},peers),r=rooms.get(d.target.room),p=r.people[0];R.post(r,p.name,a.id+' BLOCKED\nneed permission','talk',p.id);assert.equal(c.show(a.id).state,'blocked');assert.throws(()=>c.review({id:a.id,verdict:'accept'}));c.cancel(a.id)
  R.chatJoin(r,p);R.chatPass(r,p);const b=c.create({category:'general',text:'next'},peers);assert.throws(()=>c.send({id:b.id,target,allowUnknown:true},peers),/기존 방/);const e=c.send({id:b.id,target,room:r.id,allowUnknown:true},peers);R.post(r,'owner','new unrelated owner task','owner');R.post(r,p.name,b.id+' RESULT\nwrong turn','talk',p.id);assert.equal(c.show(e.id).state,'uncertain');advance(31*60000);assert.equal(c.show(e.id).state,'uncertain')
})
test('uncertain delivery is never resent, corrupt state fails closed',t=>{
  const {c,opts,posts,agent,file}=fixture(t,true);const a=c.create({category:'general',text:'test'},peers),target=agent('gemini-agent').targets[0].id;assert.equal(c.send({id:a.id,target,allowUnknown:true},peers).state,'uncertain');const restarted=crownCore(opts);assert.throws(()=>restarted.send({id:a.id,target,allowUnknown:true},peers),/재전송/);assert.equal(posts(),1);fs.writeFileSync(file,'{"version":2}');assert.throws(()=>restarted.snapshot(peers),/상태 파일/)
})
test('Codex snapshot uses documented numeric windows and denial, rejects malformed or missing fields',()=>{
  const now=Date.now(),result={rateLimits:{limitId:'codex',primary:{usedPercent:25,windowDurationMins:300,resetsAt:Math.trunc(now/1000)+60},secondary:{usedPercent:95,windowDurationMins:10080,resetsAt:null}},ordinaryUsageAllowed:false},ws=codexWindows(result,now);assert.deepEqual(ws.map(w=>w.remaining),[75,5]);assert.ok(ws.every(w=>w.denied&&w.source==='codex-rpc'));assert.throws(()=>codexWindows({rateLimits:{primary:{usedPercent:'10'}}}),/형식/);assert.throws(()=>codexWindows({rateLimits:{}}),/구간/)
})
test('Codex mock stdio only performs initialize, initialized, and read; no account modification/model call',async t=>{
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'crown-rpc-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));const f=path.join(d,'fake-codex'),log=path.join(d,'log');fs.writeFileSync(f,`#!/usr/bin/env node\nconst fs=require('node:fs'),rl=require('node:readline').createInterface({input:process.stdin});rl.on('line',l=>{const m=JSON.parse(l);fs.appendFileSync(${JSON.stringify(log)},m.method+'\\n');if(m.id===0)console.log(JSON.stringify({id:0,result:{}}));if(m.id===1)console.log(JSON.stringify({id:1,result:{rateLimits:{primary:{usedPercent:50}}}}))})\n`,{mode:0o700});const ws=await readCodexQuota({bin:f,timeout:5000});assert.equal(ws[0].remaining,50);assert.equal(fs.readFileSync(log,'utf8'),'initialize\ninitialized\naccount/rateLimits/read\n')
})
test('isolated AIGIT + CROWN: owner task routed to real room, response verified, guest/plugin denied, restart preserves state', {timeout:35000},async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'crown-e2e-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));const base='http://127.0.0.1:'+port+'/api/'
  fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({autoUpdate:false,office:{enabled:false},machines:[]}));let server
  async function start(){server=spawn(process.execPath,[path.resolve(import.meta.dirname,'../server.mjs')],{env:{...process.env,AGENTTALK_HOME:home,AGENTTALK_PORT:String(port),AGENTTALK_NO_OFFICE:'1',AGENTTALK_NO_AUTOUPDATE:'1',AGENTTALK_LOCAL_PEERS:'python'},stdio:'ignore'});for(let i=0;i<100;i++){try{if((await fetch(base+'hello')).ok&&fs.existsSync(path.join(home,'owner.token')))return}catch{}await sleep(100)}throw Error('server not ready')}
  async function stop(){if(server&&server.exitCode===null){const exit=new Promise(r=>server.once('exit',r));server.kill();await exit}}
  t.after(stop);await start()
  const owner=fs.readFileSync(path.join(home,'owner.token'),'utf8').trim(),plugin=fs.readFileSync(path.join(home,'plugin.token'),'utf8').trim()
  const req=async(method,ep,body,token=owner)=>{const r=await fetch(base+ep,{method,headers:{'x-agenttalk':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();return{status:r.status,j}}
  const api=async(...a)=>{const r=await req(...a);assert.equal(r.status,200,JSON.stringify(r.j));return r.j}
  assert.equal((await req('GET','crown',undefined,plugin)).status,403);assert.equal((await req('POST','crown',{action:'quota',pool:'gemini-agent',label:'daily',remaining:100},'fake')).status,403)
  assert.equal((await req('POST','crown',{action:'subscription-antigravity'},plugin)).status,403)
  const usage=await api('GET','crown-usage')
  assert.deepEqual(usage.agents.map(a=>a.id).sort(),['antigravity','codex','gemini-agent','muse'])
  assert.equal((await api('GET','crown')).agents.length,7)
  for(const pool of ['pickle','bird'])assert.equal((await req('POST','crown',{action:'quota',pool,label:'daily',remaining:99})).status,410)
  assert.equal((await req('POST','pickle-quota',{})).status,410)
  assert.equal(fs.existsSync(path.join(home,'pickle-quota.json')),false)
  await api('POST','gemini-agent',{ready:true});const draft=await api('POST','crown',{action:'create',category:'research',text:'return harmless TEST_OK only'});assert.equal((await api('GET','rooms')).rooms.length,0)
  const target=draft.recommendations.find(x=>x.provider==='gemini-agent').target;const d=await api('POST','crown',{action:'dispatch',id:draft.id,target,allowUnknown:true});assert.equal(d.state,'awaiting-reply');const room=d.target.room,seat=(await api('POST','gemini-agent',{ready:true})).seats.find(s=>s.room===room),tok=seat.code.split('.')[2]
  assert.equal((await req('POST','crown',{action:'review',id:draft.id,verdict:'accept'},tok)).status,403);assert.equal((await req('GET','rooms/'+room,undefined,plugin)).status,403)
  const turn=await api('GET','rooms/'+room+'/wait',undefined,tok);assert.equal(turn.state,'turn');assert.match(turn.text,/TEST_OK/);await api('POST','rooms/'+room+'/say',{text:draft.id+' RESULT\nTEST_OK'},tok)
  const shown=await api('GET','crown?id='+draft.id);assert.equal(shown.state,'awaiting-review');assert.match(shown.result,/TEST_OK/);await stop();await start();assert.equal((await api('GET','crown?id='+draft.id)).state,'awaiting-review');assert.equal((await api('POST','crown',{action:'review',id:draft.id,verdict:'accept'})).state,'completed');assert.equal((await req('POST','crown',{action:'dispatch',id:draft.id,target,allowUnknown:true})).status,409)
})
test('auto dispatch selects exactly one verified ready endpoint, rejects unknown/manual/exhausted even with allow-unknown',t=>{
  const {c,posts,now}=fixture(t);const a=c.create({category:'research',text:'harmless draft'},peers);assert.throws(()=>c.send({id:a.id,target:'auto',allowUnknown:true},peers),/확인된 한도/);c.quota({pool:'bird',label:'daily',remaining:100});c.quota({pool:'gemini-agent',label:'daily',remaining:0});assert.throws(()=>c.send({id:a.id,target:'auto'},peers),/확인된 한도/);c.quota({pool:'openai-chat-codex',label:'5h',remaining:60,resetAt:now()+60000});assert.equal(c.send({id:a.id,target:'auto'},peers).target.provider,'codex');assert.equal(posts(),1)
})

test('Antigravity inspect invokes only published read command; JSON is not converted into a fabricated quota',async t=>{
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'crown-agy-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));const f=path.join(d,'agy');fs.writeFileSync(f,'#!/usr/bin/env node\nif(process.argv.slice(2).join(" ")!=="usage --json")process.exit(1);console.log(JSON.stringify({fixture:true,undocumentedShape:42}))\n',{mode:0o700});assert.deepEqual(await inspectAntigravity({bin:f}),{fixture:true,undocumentedShape:42})
})
test('F41 subscription observations are separate from manual quota, persist and fail closed',t=>{
 const {c,now,opts,advance}=fixture(t)
 const windows=['Gemini Models / Weekly','Gemini Models / Five Hour','Claude and GPT models / Weekly','Claude and GPT models / Five Hour'].map(label=>({label,remaining:100,observedAt:now(),resetAt:null,source:'agy-usage',denied:false}))
 assert.equal(c.subscriptionQuota('antigravity',windows).subscription.state,'verified')
 assert.equal(crownCore(opts).usage().find(a=>a.id==='antigravity').quota.remaining,100)
 advance(31*60000)
 assert.equal(c.usage().find(a=>a.id==='antigravity').subscription.state,'stale')
 assert.equal(c.subscriptionQuota('antigravity',null).subscription.state,'blocked')
 assert.equal(c.usage().find(a=>a.id==='antigravity').quota.remaining,null)
 assert.throws(()=>c.subscriptionQuota('antigravity',[{...windows[0],source:'manual'}]))
})

test('F41 blocked real observations stay display-only; transient failures preserve stale evidence',t=>{
 const {c,now,opts,advance}=fixture(t),rows=[{label:'codex/primary 300min',remaining:63,observedAt:now(),resetAt:null,source:'codex-rpc',denied:false}];
 const observation=c.subscriptionQuota('codex',rows,'paid_credits_unconfirmed');
 assert.equal(observation.subscription.state,'blocked');assert.equal(observation.quota.windows[0].remaining,63);
 assert.equal(crownCore(opts).usage().find(a=>a.id==='codex').quota.remaining,63);
 assert.equal(c.snapshot([],null).agents.find(a=>a.id==='codex').quota.remaining,null);
 advance(1000);c.subscriptionQuota('codex',null,'probe_failed');
 const stale=c.usage().find(a=>a.id==='codex');
 assert.equal(stale.quota.remaining,null);assert.equal(stale.quota.windows[0].fresh,false);assert.equal(stale.quota.windows[0].remaining,63);
});
