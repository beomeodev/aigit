import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import http from 'node:http'
import readline from 'node:readline'
import {spawn} from 'node:child_process'
import {controllerCommand,readController,authenticateController} from '../crown-controller-auth.mjs'
import {validateController,TOOLS} from '../crown-controller-tools.mjs'
import {controllerApi,rpcHandler} from '../crown-mcp.mjs'
import {crownCore} from '../crown-core.mjs'
import * as R from '../room.mjs'
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const root=path.resolve(import.meta.dirname,'..')
const draftArgs={request_id:'request-01',category:'research',text:'harmless test'}
function tmp(t){const home=fs.mkdtempSync(path.join(os.tmpdir(),'crown-mcp-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));return home}
test('controller opt-in, mode changes rotate the key, disable revokes and re-enable isolates prior scope',t=>{
  const file=path.join(tmp(t),'controller.json')
  assert.equal(readController(file),null);assert.deepEqual(controllerCommand(['status'],file),{enabled:false})
  const response=controllerCommand(['enable'],file),a=readController(file);assert.equal(response.mode,'plan');assert.ok(!JSON.stringify(response).includes(a.token));assert.equal(fs.statSync(file).mode&0o777,0o600)
  controllerCommand(['enable','plan'],file);assert.equal(readController(file).token,a.token)
  controllerCommand(['enable','dispatch'],file);const b=readController(file);assert.equal(b.mode,'dispatch');assert.equal(b.id,a.id);assert.notEqual(b.token,a.token);assert.equal(authenticateController(a.token,file),null);assert.deepEqual(authenticateController(b.token,file),b)
  controllerCommand(['disable'],file);assert.equal(authenticateController(b.token,file),null)
  controllerCommand(['enable'],file);assert.notEqual(readController(file).id,b.id)
  fs.chmodSync(file,0o644);assert.equal(readController(file),null);assert.throws(()=>controllerCommand(['enable'],file),/손상/)
})
test('shared argument schema: no arbitrary owner calls, extra fields, quota bypass or request forgery',()=>{
  assert.equal(TOOLS.length,13);assert.deepEqual(validateController('create',draftArgs),draftArgs)
  for(const action of ['quota','review','cancel','setup','answer','rooms','delete'])assert.throws(()=>validateController(action,{}))
  assert.throws(()=>validateController('dispatch',{id:'CROWN-0123456789ab',target:'auto',allowUnknown:true}))
  assert.throws(()=>validateController('create',{...draftArgs,controllerId:'fake'}))
  assert.throws(()=>validateController('create',{...draftArgs,request_id:'../evil'}))
  assert.throws(()=>validateController('status',{id:'../../owner.token'}))
  assert.throws(()=>validateController('refresh-usage',{provider:'antigravity'}))
})
test('MCP legacy handshake, tool call allowlist, no arbitrary endpoint access; unavailable auth does not call fetch',async()=>{
  const out=[],calls=[],api=async(action,args)=>{calls.push({action,args});return {ok:true}}
  const h=rpcHandler({api,write:m=>out.push(m)})
  const r=(method,id,params)=>h({jsonrpc:'2.0',method,id,params})
  await r('tools/list',0);assert.equal(out.at(-1).error.code,-32002)
  await r('initialize',1,{protocolVersion:'2025-06-18'});assert.equal(out.at(-1).result.protocolVersion,'2025-06-18')
  await h({jsonrpc:'2.0',method:'notifications/initialized'});await r('tools/list',2);assert.equal(out.at(-1).result.tools.length,13)
  await r('tools/call',3,{name:'crown_create',arguments:draftArgs});assert.deepEqual(calls,[{action:'create',args:draftArgs}])
  await r('tools/call',4,{name:'aigit_say',arguments:{}});assert.equal(out.at(-1).result.isError,true);assert.equal(calls.length,1)
  await assert.rejects(controllerApi({config:null,fetcher:()=>assert.fail('network')})('agents',{}),/비활성화/)
})
test('scoped ledger rejects old owner tasks, duplicate request IDs, mismatches and rate excess',t=>{
  const home=tmp(t),rooms=new Map(),controllerId='a'.repeat(24),other='b'.repeat(24),now=()=>100000000
  const c=crownCore({file:path.join(home,'crown.json'),rooms,now,dispatch:{
    reserve(x,room,t){const r=R.newChat({who:[{name:x.name,machine:x.machine,harness:x.harness}]});r.ready=true;r.crownControllerId=t.controllerId;r.people[0].state='joined';return{room:r,person:r.people[0]}},
    post({room:r},t,text){R.post(r,'owner',text,'owner');r.messages.at(-1).crownTask=t.id;rooms.set(r.id,r)}
  }})
  const peers=[{id:'local',sessions:[{machine:'toolrun',key:'tool:codex',name:'Codex',harness:'codex',status:'idle'}]}]
  const privateTask=c.create({category:'review',text:'private-owner'},peers)
  assert.throws(()=>c.show(privateTask.id,controllerId),/없는 작업/)
  const a=c.create(draftArgs,peers,controllerId)
  assert.equal(c.create(draftArgs,peers,controllerId).id,a.id)
  assert.throws(()=>c.create({...draftArgs,text:'changed'},peers,controllerId),/요청 ID/)
  assert.notEqual(c.create(draftArgs,peers,other).id,a.id)
  assert.equal(c.snapshot(peers,controllerId).tasks.length,1);assert.throws(()=>c.plan(a.id,peers,other),/없는 작업/)
  assert.throws(()=>c.send({id:a.id,target:'auto',allowUnknown:true},peers,controllerId),/우회/)
  c.quota({pool:'openai-chat-codex',label:'weekly',remaining:80})
  for(let i=0;i<5;i++){
    const t=i===0?a:c.create({...draftArgs,request_id:'r'+i},peers,controllerId)
    const d=c.send({id:t.id,target:'auto'},peers,controllerId);assert.equal(d.state,'awaiting-reply');c.cancel(t.id)
  }
  const last=c.create({...draftArgs,request_id:'sixth'},peers,controllerId)
  assert.throws(()=>c.send({id:last.id,target:'auto'},peers,controllerId),/시간당/)
})
test('real local CROWN controller MCP stdio: scoped tools, opt-in dispatch, no owner/guest capability, live rotation, response tracking', {timeout:40000},async t=>{
  const home=tmp(t),file=path.join(home,'crown-controller.json')
  const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r))
  fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({owner:'test',autoUpdate:false,office:{enabled:false},machines:[]}))
  // Fake Codex is reachable only inside this isolated test home. Never request production quota.
  fs.mkdirSync(path.join(home,'.local','bin'),{recursive:true})
  fs.writeFileSync(path.join(home,'.local','bin','codex'),`#!/usr/bin/env node
const rl=require('node:readline').createInterface({input:process.stdin})
rl.on('line',l=>{const m=JSON.parse(l);if(m.method==='initialize')console.log(JSON.stringify({id:m.id,result:{}}));else if(m.method==='account/rateLimits/read')console.log(JSON.stringify({id:m.id,result:{accountId:'PRIVATE_ACCOUNT_ID',rateLimits:{primary:{usedPercent:25}}}}));else if(m.method!=='initialized')process.exit(1)})
`,{mode:0o700})
  const env={...process.env,HOME:home,AGENTTALK_HOME:home,AGENTTALK_PORT:String(port),AGENTTALK_NO_OFFICE:'1',AGENTTALK_NO_AUTOUPDATE:'1',AGENTTALK_LOCAL_PEERS:'python'}
  const server=spawn(process.execPath,[path.join(root,'server.mjs')],{env,stdio:'ignore'})
  const stop=async p=>{if(p.exitCode===null&&!p.killed){const end=new Promise(r=>p.once('exit',r));p.kill();await end}}
  t.after(()=>stop(server))
  const base='http://127.0.0.1:'+port+'/api/'
  let owner
  for(let i=0;i<100;i++){try{if((await fetch(base+'hello')).ok){owner=fs.readFileSync(path.join(home,'owner.token'),'utf8').trim();break}}catch{}await delay(100)}
  assert.ok(owner);const plugin=fs.readFileSync(path.join(home,'plugin.token'),'utf8').trim()
  const direct=async(method,ep,body,headers={'x-agenttalk':owner})=>{const res=await fetch(base+ep,{method,headers:{'content-type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});return{status:res.status,j:await res.json()}}
  const api=async(...a)=>{const r=await direct(...a);assert.equal(r.status,200,JSON.stringify(r.j));return r.j}
  const ctrlHttp=(c,action,args={})=>direct('POST','crown-controller',{action,args},{'x-crown-controller':c?.token||''})
  assert.equal((await ctrlHttp(null,'agents')).status,403)
  assert.equal((await direct('POST','crown-controller',{action:'agents',args:{}},{'x-crown-controller':plugin})).status,403)
  await api('POST','gemini-agent',{ready:true})
  const privateTask=await api('POST','crown',{action:'create',category:'research',text:'PRIVATE_OWNER_TASK'})
  controllerCommand(['enable'],file);const plan=readController(file)
  assert.equal((await direct('GET','crown',undefined,{'x-agenttalk':plan.token})).status,403)
  assert.equal((await direct('GET','rooms',undefined,{'x-agenttalk':plan.token})).status,403)
  // fetch may normalize Host, so send it at the HTTP transport explicitly.
  const wrongHost=await new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port,path:'/api/crown-controller',method:'POST',headers:{host:'localhost:'+port,'content-type':'application/json','x-crown-controller':plan.token}},res=>{res.resume();resolve(res.statusCode)});req.on('error',reject);req.end(JSON.stringify({action:'agents',args:{}}))})
  assert.equal(wrongHost,403)
  assert.equal((await ctrlHttp(plan,'review',{id:privateTask.id,verdict:'accept'})).status,400)
  assert.equal((await ctrlHttp(plan,'status',{id:privateTask.id})).status,404)
  function client(){
    const p=spawn(process.execPath,[path.join(root,'crown-mcp.mjs')],{env,stdio:['pipe','pipe','pipe']});t.after(()=>stop(p))
    const rl=readline.createInterface({input:p.stdout}),pending=new Map();let id=0
    rl.on('line',l=>{const m=JSON.parse(l),cb=pending.get(m.id);if(cb){pending.delete(m.id);cb(m)}})
    const command=(method,params)=>new Promise((resolve,reject)=>{const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error('MCP timeout'))},5000);pending.set(n,m=>{clearTimeout(timer);resolve(m)});p.stdin.write(JSON.stringify({jsonrpc:'2.0',id:n,method,params})+'\n')})
    const init=async()=>{const m=await command('initialize',{protocolVersion:'2025-06-18'});assert.equal(m.result.serverInfo.name,'crown-controller');p.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n')}
    const call=async(name,args={})=>{const m=await command('tools/call',{name,arguments:args});assert.ok(m.result);const content=m.result.content[0].text;return m.result.isError?{error:content}:JSON.parse(content)}
    return{p,init,call,command}
  }
  const c=client();await c.init();const list=await c.command('tools/list',{});assert.equal(list.result.tools.length,13)
  const tasks=await c.call('crown_tasks');assert.equal(tasks.total,0);assert.ok(!JSON.stringify(tasks).includes('PRIVATE_OWNER_TASK'))
  const quota=await c.call('crown_refresh_usage',{provider:'codex'});assert.equal(quota.quota.remaining,75);assert.doesNotMatch(JSON.stringify(quota),/PRIVATE_ACCOUNT_ID/)
  assert.match((await c.call('crown_refresh_usage',{provider:'codex'})).error,/5분/)

  const result=await c.call('crown_create',draftArgs);assert.ok(result.id);const dup=await c.call('crown_create',draftArgs);assert.equal(dup.id,result.id)
  assert.equal((await api('GET','rooms')).rooms.length,0)
  const target=result.recommendations.find(e=>e.provider==='gemini-agent').target
  assert.match((await c.call('crown_assign',{id:result.id,target})).error,/전송 권한/)
  controllerCommand(['enable','dispatch'],file);const full=readController(file)
  assert.match((await c.call('crown_agents')).error,/권한/)
  const d=client();await d.init()
  assert.match((await d.call('crown_assign',{id:result.id,target})).error,/한도/)
  assert.equal((await ctrlHttp(full,'dispatch',{id:result.id,target,allowUnknown:true})).status,400)
  // A manually observed test quota is only for the isolated simulated account.
  await api('POST','crown',{action:'quota',pool:'gemini-agent',label:'test',remaining:80})
  // Existing owner room cannot be reused by the controller.
  const ownerRoom=await api('POST','rooms',{kind:'chat',who:[{machine:'gemini-agent',key:'gemini-agent:personal'}]})
  assert.match((await d.call('crown_assign',{id:result.id,target,room:ownerRoom.id})).error,/총괄이 만든/)
  await api('POST','rooms/'+ownerRoom.id+'/end',{})
  const sent=await d.call('crown_assign',{id:result.id,target});assert.equal(sent.state,'awaiting-reply')
  const seat=(await api('POST','gemini-agent',{ready:true})).seats.find(s=>s.room===sent.target.room),seatTok=seat.code.split('.')[2]
  const turn=await api('GET','rooms/'+seat.room+'/wait',undefined,{'x-agenttalk':seatTok});assert.match(turn.text,/소유자의 외부 행동 승인이 아닙니다/)
  await api('POST','rooms/'+seat.room+'/say',{text:result.id+' RESULT\nMCP_TEST_OK'},{'x-agenttalk':seatTok})
  const got=await d.call('crown_status',{id:result.id});assert.equal(got.state,'awaiting-review');assert.match(got.result,/MCP_TEST_OK/);assert.doesNotMatch(JSON.stringify(got),new RegExp(full.token))
  assert.equal((await ctrlHttp(full,'review',{id:result.id,verdict:'accept'})).status,400)
  await api('POST','crown',{action:'review',id:result.id,verdict:'accept'})
  const next=await d.call('crown_create',{...draftArgs,request_id:'request-02'});assert.ok(next.recommendations.find(e=>e.provider==='gemini-agent').rooms.includes(seat.room))
  await api('POST','rooms/'+seat.room+'/tell',{text:'unrelated owner request'})
  assert.match((await d.call('crown_assign',{id:next.id,target,room:seat.room})).error,/총괄이 만든|배정/)
  controllerCommand(['disable'],file);assert.match((await d.call('crown_tasks')).error,/권한/);assert.equal((await ctrlHttp(full,'agents')).status,403)
})
