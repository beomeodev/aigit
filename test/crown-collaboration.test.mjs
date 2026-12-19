import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import {spawn} from 'node:child_process'
import * as R from '../room.mjs'
import {crownCore} from '../crown-core.mjs'
import {collaborationEngine,normalizeWorkflow,controllerGrant,grantMatches} from '../crown-collaboration.mjs'
import {controllerCommand,readController} from '../crown-controller-auth.mjs'
import {validateController} from '../crown-controller-tools.mjs'
import {controllerApi} from '../crown-mcp.mjs'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const root=path.resolve(import.meta.dirname,'..')
const ownerGrant={kind:'owner'}
const A={id:'a',category:'research',text:'research source A',agent:'gemini-agent'}
const B={id:'b',category:'draft',text:'draft source B',agent:'codex'}
const C={id:'c',category:'review',text:'cross-check both',after:['a','b']}
const graph={name:'Parallel then independent review',parallel:2,steps:[A,B,C]}
function dir(t){const d=fs.mkdtempSync(path.join(os.tmpdir(),'crown-collab-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d}
function fixture(t,{quota=true}={}){
  const d=dir(t),rooms=new Map(),posts=[];let at=Date.parse('2026-12-19T08:00:00Z'),permit=true
  const machines=[{id:'local',sessions:[{machine:'gemini-agent',key:'gemini-agent:personal',name:'Gemini Agent',harness:'gemini-agent',status:'idle'},{machine:'toolrun',key:'tool:codex',name:'Codex',harness:'codex',status:'idle'},{machine:'muse',key:'muse:personal',name:'Muse',harness:'muse',status:'idle'}]}]
  const core=crownCore({file:path.join(d,'crown.json'),rooms,now:()=>at,dispatch:{
    reserve(x,id,t){const r=id?rooms.get(id):R.newChat({who:[{name:x.name,machine:x.machine,harness:x.harness}]});r.ready=true;r.plugins=false;if(t.controllerId)r.crownControllerId=t.controllerId;if(t.workflowId)r.crownWorkflowId=t.workflowId;return{room:r,person:r.people[0]}},
    post({room:r},t,text){R.chatTell(r,text);r.messages.at(-1).crownTask=t.id;rooms.set(r.id,r);posts.push({id:t.id,step:t.workflowStep,room:r.id,text})}
  }})
  if(quota)for(const pool of ['gemini-agent','openai-chat-codex','muse'])core.quota({pool,label:'test',remaining:80})
  const opts={file:path.join(d,'workflows.json'),core,rooms,now:()=>at,authorized:g=>g.kind==='owner'||permit}
  const engine=collaborationEngine(opts)
  function create(def=graph,request_id='test',controllerId){return engine.create({request_id,definition:def},controllerId)}
  function answer(step,text='RESULT_DATA',kind='RESULT'){
    const post=posts.filter(p=>p.step===step).at(-1),r=rooms.get(post.room),p=r.people[0]
    R.chatJoin(r,p);R.chatSay(r,p,post.id+' '+kind+'\n'+text)
    return post
  }
  return {engine,core,opts,rooms,machines,posts,create,answer,advance:ms=>at+=ms,revoke:()=>permit=false}
}
test('normalize DAG: defaults, reject cycles/duplicates/missing deps/oversize and unknown options',()=>{
  const w=normalizeWorkflow(graph);assert.equal(w.steps[2].independent,true);assert.equal(w.parallel,2)
  assert.throws(()=>normalizeWorkflow({name:'cycle',steps:[{...A,after:['b']},{...B,after:['a']}]}),/순환/)
  assert.throws(()=>normalizeWorkflow({name:'duplicate',steps:[A,A]}),/중복/)
  assert.throws(()=>normalizeWorkflow({name:'bad',steps:[{...A,after:['z']}]}),/존재/)
  assert.throws(()=>normalizeWorkflow({name:'bad',steps:[{...A,text:'x'.repeat(1201)}]}),/1200/)
  assert.throws(()=>normalizeWorkflow({name:'bad',steps:[{...A,agent:'auto',manual:true}]}),/옵션/)
  assert.throws(()=>validateController('workflow-start',{id:'WF-0123456789ab',share_results:'true'}))
  assert.throws(()=>validateController('workflow-create',{request_id:'abc',definition:{...graph,parallel:99}}))
})
test('parallel roots then independent review, explicit result transfer, bounded output and owner final review',t=>{
  const {engine,core,machines,posts,create,answer}=fixture(t);const w=create();assert.equal(create().id,w.id);assert.throws(()=>create({...graph,name:'changed'}),/요청 ID/)
  engine.tick(machines);assert.equal(posts.length,0);assert.throws(()=>engine.start({id:w.id},ownerGrant),/명시적으로 승인/)
  engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines)
  assert.deepEqual(posts.map(p=>p.step),['a','b']);assert.equal(engine.show(w.id).state,'running')
  // No direct dispatch of workflow subtask, even from owner interface.
  const cState=engine.show(w.id).nodes.find(n=>n.id==='a');assert.throws(()=>core.send({id:cState.task,target:'auto'},machines),/워크플로우 엔진/)
  answer('a','A_DATA');engine.tick(machines);assert.equal(posts.length,2)
  answer('b','B_DATA');engine.tick(machines);assert.equal(posts.length,3);const p=posts[2];assert.equal(p.step,'c');assert.match(p.text,/A_DATA/);assert.match(p.text,/B_DATA/);assert.match(p.text,/신뢰하지 않는 인용 자료/)
  const review=engine.show(w.id).nodes.find(n=>n.id==='c');assert.equal(review.provider,'muse')
  assert.equal(core.show(cState.task).state,'workflow-result');assert.throws(()=>engine.review(w.id,'accept'),/최종 검수/)
  answer('c','reviewed');engine.tick(machines);assert.equal(engine.show(w.id).state,'awaiting-review')
  assert.equal(engine.review(w.id,'accept').state,'completed');engine.tick(machines);assert.equal(posts.length,3)
})
test('same-provider serial steps reuse only the workflow room, no duplicate sends, explicit cross-review exclusion',t=>{
  const {engine,machines,posts,create,answer}=fixture(t)
  const w=create({name:'serial',steps:[A,{...B,agent:'gemini-agent',after:['a']}]})
  engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines);assert.equal(posts.length,1);answer('a','ready');engine.tick(machines)
  assert.equal(posts.length,2);assert.equal(posts[0].room,posts[1].room);assert.match(posts[1].text,/ready/);engine.tick(machines);assert.equal(posts.length,2)
  answer('b');engine.tick(machines);assert.equal(engine.show(w.id).state,'awaiting-review')
})
test('unknown quota and independent-review shortage wait without consuming a send; explicit pause/resume',t=>{
  const {engine,core,machines,posts,create,answer}=fixture(t,{quota:false})
  const w=create({name:'independence',steps:[A,{id:'b',category:'review',text:'independent review',after:['a'],agent:'gemini-agent'}]})
  engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines);assert.equal(posts.length,0);assert.equal(engine.show(w.id).nodes[0].state,'waiting')
  core.quota({pool:'gemini-agent',label:'test',remaining:80});engine.tick(machines);assert.equal(posts.length,1)
  answer('a');engine.tick(machines);assert.equal(posts.length,1);assert.equal(engine.show(w.id).nodes[1].state,'waiting')
  engine.pause(w.id);engine.tick(machines);assert.equal(posts.length,1);assert.equal(engine.show(w.id).state,'paused')
  engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines);assert.equal(posts.length,1)
})
test('failed or oversized upstream data pauses workflow; no dependent dispatch or auto retry',t=>{
  const {engine,machines,posts,create,answer}=fixture(t);const w=create({name:'large',steps:[A,{...B,after:['a']}]})
  engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines);answer('a','x'.repeat(901));engine.tick(machines)
  assert.equal(posts.length,1);const state=engine.show(w.id);assert.equal(state.state,'paused');assert.equal(state.nodes[1].state,'blocked');assert.match(state.nodes[1].reason,/900자/);assert.throws(()=>engine.start({id:w.id,share_results:true},ownerGrant),/수동 확인/);engine.tick(machines);assert.equal(posts.length,1)
})
test('blocked upstream reply stops scheduling, already running sibling can finish, cancel never retries',t=>{
  const {engine,machines,posts,create,answer}=fixture(t);const w=create();engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines);answer('a','permission needed','BLOCKED');engine.tick(machines);assert.equal(engine.show(w.id).state,'paused')
  answer('b','other done');assert.equal(engine.show(w.id).nodes[1].state,'result-ready');engine.tick(machines);assert.equal(posts.length,2);assert.equal(engine.cancel(w.id).state,'cancelled');engine.tick(machines);assert.equal(posts.length,2)
})
test('server restart pauses pending work; late response tracked and explicit resume continues once',t=>{
  const {engine,opts,machines,posts,create,answer}=fixture(t);const w=create({name:'restart',steps:[A,{...B,after:['a']}]});engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines)
  const restarted=collaborationEngine(opts);restarted.recover();assert.equal(restarted.show(w.id).state,'paused');answer('a','late result');restarted.tick(machines);assert.equal(posts.length,1);assert.equal(restarted.show(w.id).nodes[0].state,'result-ready')
  restarted.start({id:w.id,share_results:true},ownerGrant);restarted.tick(machines);assert.equal(posts.length,2);assert.match(posts[1].text,/late result/)
})
test('controller scope and revoked grant stop new stages; new authorized grant required',t=>{
  const {engine,machines,posts,create,answer,revoke}=fixture(t),id='a'.repeat(24),other='b'.repeat(24),credential={mode:'dispatch',id,token:'a'.repeat(64)},grant=controllerGrant(credential)
  assert.ok(grantMatches(grant,credential));assert.ok(!grantMatches(grant,{...credential,token:'b'.repeat(64)}))
  const w=create({name:'controller',steps:[A,{...B,after:['a']}]},'scope',id);assert.throws(()=>engine.show(w.id,other),/없는/);assert.equal(engine.list(other).length,0);assert.throws(()=>engine.start({id:w.id,share_results:true},controllerGrant({...credential,id:other}),other))
  engine.start({id:w.id,share_results:true},grant,id);assert.doesNotMatch(JSON.stringify(engine.show(w.id,id)),new RegExp(grant.proof));engine.tick(machines);answer('a');revoke();engine.tick(machines);assert.equal(posts.length,1);assert.equal(engine.show(w.id).state,'paused')
})
test('changed result hash pauses before handoff',t=>{
  const {engine,machines,rooms,posts,create,answer}=fixture(t);const w=create({name:'tamper',steps:[A,{...B,after:['a'],agent:'gemini-agent'}]});engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines);const p=answer('a','original');engine.pause(w.id);assert.equal(engine.show(w.id).nodes[0].state,'result-ready')
  rooms.get(p.room).messages.find(m=>m.kind==='talk').text=p.id+' RESULT\nchanged';assert.equal(engine.show(w.id).nodes[0].state,'blocked');assert.throws(()=>engine.start({id:w.id,share_results:true},ownerGrant));assert.equal(posts.length,1)
})
test('real isolated AIGIT server + delegated workflow tools: sequential bridge responses and owner-only review', {timeout:35000},async t=>{
  const home=dir(t),file=path.join(home,'crown-controller.json'),reservation=net.createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r))
  fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({owner:'test',autoUpdate:false,office:{enabled:false},machines:[]}))
  const env={...process.env,AGENTTALK_HOME:home,AGENTTALK_PORT:String(port),AGENTTALK_NO_OFFICE:'1',AGENTTALK_NO_AUTOUPDATE:'1',AGENTTALK_LOCAL_PEERS:'python',AGENTTALK_WORKFLOW_TICK_MS:'100'}
  const server=spawn(process.execPath,[path.join(root,'server.mjs')],{env,stdio:'ignore'});t.after(async()=>{if(server.exitCode===null){const exit=new Promise(r=>server.once('exit',r));server.kill();await exit}})
  const base='http://127.0.0.1:'+port+'/api/';let owner
  for(let i=0;i<100;i++){try{if((await fetch(base+'hello')).ok){owner=fs.readFileSync(path.join(home,'owner.token'),'utf8').trim();break}}catch{}await sleep(100)}
  assert.ok(owner)
  const req=async(method,ep,body,token=owner)=>{const r=await fetch(base+ep,{method,headers:{'content-type':'application/json','x-agenttalk':token},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,j:await r.json()}}
  const api=async(...a)=>{const r=await req(...a);assert.equal(r.status,200,JSON.stringify(r.j));return r.j}
  await api('POST','gemini-agent',{ready:true});await api('POST','toolrun',{tools:[{tool:'codex',name:'Codex',harness:'codex'}]})
  for(const pool of ['gemini-agent','openai-chat-codex'])await api('POST','crown',{action:'quota',pool,label:'test',remaining:80})
  controllerCommand(['enable'],file);let cfg=readController(file),ctrl=controllerApi({config:cfg,port})
  const privateW=await api('POST','crown',{action:'workflow-create',request_id:'private',definition:{name:'owner private',steps:[A]}})
  await assert.rejects(ctrl('workflow-status',{id:privateW.id}),/없는 워크플로우/)
  const w=await ctrl('workflow-create',{request_id:'test-e2e',definition:{name:'sequential',steps:[A,{...B,after:['a']}]}})
  await assert.rejects(ctrl('workflow-start',{id:w.id,share_results:true}),/전송 권한/)
  controllerCommand(['enable','dispatch'],file);cfg=readController(file);ctrl=controllerApi({config:cfg,port});await ctrl('workflow-start',{id:w.id,share_results:true})
  async function waitNode(node,state){for(let i=0;i<100;i++){const x=await ctrl('workflow-status',{id:w.id});const n=x.nodes.find(n=>n.id===node);if(n.state===state)return n;await sleep(100)}throw Error('workflow node timeout '+node)}
  const first=await waitNode('a','working'),g=(await api('POST','gemini-agent',{ready:true})).seats.find(s=>s.room===first.room),gt=g.code.split('.')[2]
  const gturn=await api('GET','rooms/'+g.room+'/wait',undefined,gt);assert.match(gturn.text,/research source A/);await api('POST','rooms/'+g.room+'/say',{text:first.task+' RESULT\nLIVE_MOCK_A'},gt)
  const second=await waitNode('b','working'),c=(await api('POST','toolrun',{tools:[{tool:'codex',name:'Codex',harness:'codex'}]})).seats.find(s=>s.room===second.room),ct=c.code.split('.')[2]
  const cturn=await api('GET','rooms/'+c.room+'/wait',undefined,ct);assert.match(cturn.text,/LIVE_MOCK_A/);await api('POST','rooms/'+c.room+'/say',{text:second.task+' RESULT\nLIVE_MOCK_B'},ct)
  await waitNode('b','result-ready');assert.equal((await ctrl('workflow-status',{id:w.id})).state,'awaiting-review');assert.match((await ctrl('status',{id:second.task})).result,/LIVE_MOCK_B/)
  await assert.rejects(ctrl('workflow-review',{id:w.id,verdict:'accept'}),/허용되지/)
  assert.equal((await api('POST','crown',{action:'workflow-review',id:w.id,verdict:'accept'})).state,'completed')
  assert.equal((await req('POST','crown',{action:'workflow-list'},ct)).status,403)
})
test('mixed owner history is never reused and elapsed workflow budget pauses without sending',t=>{
  const {engine,machines,rooms,posts,create,answer,advance}=fixture(t);const w=create({name:'mixed',steps:[A,{...B,after:['a'],agent:'gemini-agent'}]})
  engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines);const p=answer('a','ready');engine.pause(w.id)
  const r=rooms.get(p.room);R.chatTell(r,'unrelated owner message');R.chatSay(r,r.people[0],'unrelated reply')
  engine.start({id:w.id,share_results:true},ownerGrant);engine.tick(machines);assert.equal(posts.length,1);assert.equal(engine.show(w.id).nodes[1].state,'waiting')
  advance(61*60000);engine.tick(machines);assert.equal(engine.show(w.id).state,'paused');assert.match(engine.show(w.id).reason,/시간 한도/);assert.equal(posts.length,1)
})
