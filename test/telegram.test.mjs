import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import net from 'node:net'
import {createController,isPrivateOwner,splitText,messageText,pairBot,localApi,botClient,formatUsage} from '../telegram-bridge.mjs'

const conf={token:'12345:abcdefghijklmnopqrstuvwx',botId:12345,userId:42,chatId:42,offset:1}
const msg=(id,text,override={})=>({update_id:id,message:{text,from:{id:42,is_bot:false},chat:{id:42,type:'private'},...override}})
const state=()=>({botId:conf.botId,userId:conf.userId,offset:1,current:null,watch:{},peers:[]})
const r={id:'abcde123',kind:'chat',title:'테스트',status:'talking',people:[{id:'a',name:'Gemini Agent',state:'joined',machine:'gemini-agent'}],messages:[{n:1,kind:'talk',from:'Gemini Agent',text:'OLD_PRIVATE'}]}
function fixture() {
  const s=state(),calls=[],out=[],room=structuredClone(r)
  const ctrl=createController({config:conf,state:s,save(){},pace:async()=>{},bot:async(method,body)=>{assert.equal(method,'sendMessage');assert.equal(body.chat_id,42);out.push(body.text)},api:async(method,endpoint,body)=>{
    calls.push({method,endpoint,body})
    if(endpoint==='rooms')return method==='POST'?room:{rooms:[room]}
    if(endpoint==='peers?v=2')return {machines:[{id:'gemini-agent',sessions:[{name:'Gemini Agent',status:'ready',key:'gemini-agent:personal',machine:'gemini-agent'}]}]}
    if(endpoint===('rooms/'+room.id+'?peek=1'))return room
    if(endpoint===('rooms/'+room.id+'/tell')){room.messages.push({n:room.messages.length+1,kind:'owner',from:'owner',text:body.text});return{ok:true}}
    if(endpoint===('rooms/'+room.id+'/add'))return{ok:true}
    if(endpoint==='hello')return{app:'agenttalk'}
    throw Error('unexpected endpoint')
  }})
  return{s,calls,out,ctrl,room}
}
test('only paired private owner can instruct; forwarded, group, bots and unauthorised users ignored',async()=>{
  const {s,calls,ctrl}=fixture()
  for(const [i,m] of [{from:{id:43,is_bot:false}},{chat:{id:42,type:'group'}},{chat:{id:43,type:'private'}},{from:{id:42,is_bot:true}},{forward_origin:{type:'user'}}].entries()) {
    assert.equal(isPrivateOwner(msg(i+1,'/rooms',m).message,conf),false)
    await ctrl.handle(msg(i+1,'/rooms',m))
  }
  assert.equal(calls.length,0);assert.equal(s.offset,6)
})
test('explicit room subscription, no history or hidden other rooms, one owner instruction and agent reply',async()=>{
  const {s,calls,out,ctrl,room}=fixture()
  await ctrl.handle(msg(1,'/use '+room.id));assert.equal(s.watch[room.id],1)
  await ctrl.relay();assert.ok(!out.join('\n').includes('OLD_PRIVATE'))
  await ctrl.handle(msg(2,'질문'));await ctrl.handle(msg(2,'질문'))
  assert.equal(calls.filter(c=>c.endpoint.endsWith('/tell')).length,1)
  room.messages.push({n:3,kind:'talk',from:'Gemini Agent',text:'TEST_ROUND_TRIP'})
  await ctrl.relay();await ctrl.relay()
  assert.equal(out.filter(x=>x.includes('TEST_ROUND_TRIP')).length,1);assert.equal(s.watch[room.id],3)
  await ctrl.handle(msg(3,'/mute'));room.messages.push({n:4,kind:'talk',from:'Gemini Agent',text:'NOT_DELIVERED'})
  await ctrl.relay();assert.ok(!out.join('\n').includes('NOT_DELIVERED'))
})
test('agent discovery and room creation independent of provider; no arbitrary owner API or approval',async()=>{
  const {s,calls,ctrl,room,out}=fixture()
  await ctrl.handle(msg(1,'/agents'));await ctrl.handle(msg(2,'/new 1 테스트'))
  assert.equal(s.current,room.id)
  assert.deepEqual(calls.find(c=>c.method==='POST'&&c.endpoint==='rooms').body.who,[{machine:'gemini-agent',key:'gemini-agent:personal'}])
  await ctrl.handle(msg(3,'/approve'));await ctrl.handle(msg(4,'/delete'));await ctrl.handle(msg(5,'/add 1'))
  assert.equal(calls.filter(c=>c.method==='POST').length,2)
  assert.match(out.join(' '),/지원하지 않는 명령/)
})
test('multiple participants require explicit known mention; ambiguous or unknown mention never broadcasts',async()=>{
  const{ctrl,calls,room,out}=fixture();room.people.push({id:'b',machine:'toolbridge',name:'Codex',state:'joined'})
  await ctrl.handle(msg(1,'/use '+room.id));await ctrl.handle(msg(2,'안녕'));await ctrl.handle(msg(3,'@Unknown 안녕'))
  assert.equal(calls.filter(c=>c.endpoint.endsWith('/tell')).length,0)
  await ctrl.handle(msg(4,'@Codex 안녕'));assert.equal(calls.filter(c=>c.endpoint.endsWith('/tell')).length,1)
  assert.match(out.join(' '),/응답자를/)
})
test('wrong-room error identifies the selected room without forwarding to other rooms',async()=>{
  const {ctrl,calls,out,room}=fixture();room.title='Codex';room.people=[{id:'c',name:'Codex',state:'joined'}]
  await ctrl.handle(msg(1,'/use '+room.id));await ctrl.handle(msg(2,'@뮤즈 TG_OK'))
  assert.ok(!calls.some(c=>c.endpoint.endsWith('/tell')))
  assert.match(out.at(-1),/현재 방 Codex.*@Codex/);assert.match(out.at(-1),/지시는 전달되지 않았습니다/)
})
test('usage summary distinguishes absent, stale and known quotas with no fabricated reset',()=>{
  const output=formatUsage([{name:'Gemini Agent',quota:{state:'unknown',remaining:null,windows:[]}},{name:'Codex',quota:{state:'stale',remaining:null,windows:[{label:'weekly',remaining:81,observedAt:1000,resetAt:null,source:'codex-rpc',fresh:false}]}},{name:'Antigravity',quota:{state:'known',remaining:40,windows:[]}}])
  assert.match(output,/Gemini Agent: 미확인/);assert.match(output,/Codex: 관측 만료/);assert.match(output,/81% 잔여 \(만료\)/);assert.match(output,/Antigravity: 40% 잔여/)
})
test('card relay redacts fields and auth links; Unicode text split without breaking surrogate pairs',()=>{
  const rendered=messageText(r,{n:2,kind:'card',from:'Pickle',text:'card secret',card:{password:'passSECRET',live:'private-url'}})
  assert.doesNotMatch(rendered,/card secret|passSECRET|private-url/)
  assert.doesNotMatch(messageText(r,{n:3,kind:'talk',from:'Dots',text:'https://a.invalid/?k=secret'}),/secret/)
  const x='한😀'.repeat(3000),p=splitText(x);assert.equal(p.join(''),x);assert.ok(p.every(t=>t.length<=3600&&!/[\uD800-\uDBFF]$/.test(t)))
})
test('pairing requires one-time code from a private user and refuses a webhook without modifying it',async()=>{
  let printed='',queries=0
  const c=await pairBot(conf.token,{output:t=>printed=t,call:async(method)=>{
    if(method==='getMe')return{id:conf.botId,is_bot:true,username:'testbot'}
    if(method==='getWebhookInfo')return{url:''}
    assert.equal(method,'getUpdates');queries++
    return [msg(1,'/pair wrong'),msg(2,printed.split('\n').at(-1),{chat:{id:42,type:'group'}}),msg(3,printed.split('\n').at(-1))]
  }})
  assert.equal(c.userId,42);assert.equal(c.offset,4);assert.equal(queries,1)
  await assert.rejects(pairBot(conf.token,{call:async(method)=>method==='getMe'?{id:conf.botId,is_bot:true}:{url:'https://existing.invalid'}}),/웹훅/)
})
test('network clients reject arbitrary methods, do not leak Telegram token in fetch failures',async()=>{
  const bot=botClient(conf.token,async()=>{throw Error('https://api.telegram.org/bot'+conf.token)})
  await assert.rejects(bot('getMe'),e=>!e.message.includes(conf.token)&&/network/.test(e.message))
  await assert.rejects(bot('deleteWebhook'),/허용되지 않은/)
  await assert.rejects(localApi()('POST','setup/web/on',{}),/허용되지 않은/)
})
test('retry of uncertain owner submission is not automatic; duplicate update skipped',async()=>{
  const s=state(),calls=[],out=[]
  const ctrl=createController({config:conf,state:s,save(){},pace:async()=>{},bot:async(_,b)=>out.push(b.text),api:async(method,endpoint)=>{if(method==='GET')return r;calls.push(endpoint);throw Error('connection lost')}})
  await ctrl.handle(msg(1,'/use '+r.id));await ctrl.handle(msg(2,'테스트'));await ctrl.handle(msg(2,'테스트'))
  assert.equal(calls.length,1);assert.match(out.at(-1),/처리하지 못했습니다/)
})
test('real isolated AIGIT server: Telegram mock → owner → Gemini turn → agent reply → Telegram mock', {timeout:35000},async()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'aigit-telegram-'))
  const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r))
  const server=spawn(process.execPath,[path.resolve(import.meta.dirname,'../server.mjs')],{env:{...process.env,AGENTTALK_HOME:home,AGENTTALK_PORT:String(port),AGENTTALK_NO_OFFICE:'1',AGENTTALK_NO_AUTOUPDATE:'1',AGENTTALK_LOCAL_PEERS:'python'},stdio:'ignore'})
  const base='http://127.0.0.1:'+port+'/api/'
  try {
    let own
    for(let i=0;i<100;i++){try{const r=await fetch(base+'hello');if(r.ok){own=fs.readFileSync(path.join(home,'owner.token'),'utf8').trim();break}}catch{}await new Promise(r=>setTimeout(r,100))}
    assert.ok(own)
    const direct=async(method,ep,body,token=own)=>{const res=await fetch(base+ep,{method,headers:{'x-agenttalk':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const j=await res.json();assert.ok(res.ok,JSON.stringify(j));return j}
    await direct('POST','gemini-agent',{ready:true})
    const s=state(),out=[]
    const plug=fs.readFileSync(path.join(home,'plugin.token'),'utf8').trim()
    for(const endpoint of ['connection-health','crown-usage']){
      const denied=await fetch(base+endpoint,{headers:{'x-agenttalk':plug}});assert.equal(denied.status,403)
      const deniedPost=await fetch(base+endpoint,{method:'POST',headers:{'x-agenttalk':own,'content-type':'application/json'},body:'{}'});assert.equal(deniedPost.status,404)
    }
    await direct('POST','gemini-agent',{ready:false,problem:'PRIVATE_UNTRUSTED_ERROR'})
    assert.equal((await direct('GET','connection-health')).gemini.problem,'unknown')
    await direct('POST','gemini-agent',{ready:false,problem:'multiple_tabs'})
    assert.equal((await direct('GET','connection-health')).gemini.problem,'multiple_tabs')
    await direct('POST','gemini-agent',{ready:true})
    const api=localApi((url,options)=>fetch(base+url.split('/api/')[1],options),path.join(home,'owner.token'))
    const ctrl=createController({config:conf,state:s,save(){},api,pace:async()=>{},bot:async(_,body)=>out.push(body.text)})
    await ctrl.handle(msg(1,'/agents'))
    const idx=s.peers.findIndex(p=>p.machine==='gemini-agent');assert.ok(idx>=0)
    await ctrl.handle(msg(2,'/new '+(idx+1)+' Telegram 시험'));assert.ok(s.current)
    const info=await direct('POST','gemini-agent',{ready:true}),seat=info.seats.find(x=>x.room===s.current)
    assert.ok(seat);const token=seat.code.split('.')[2]
    // Participant actually joins before receiving the owner turn.
    const pending=direct('GET','rooms/'+s.current+'/wait',undefined,token)
    await new Promise(r=>setTimeout(r,100))
    await ctrl.handle(msg(3,'@Gemini Agent 답은 TG_OK만'))
    const turn=await pending
    assert.equal(turn.state,'turn');assert.match(turn.text,/TG_OK/)
    await direct('POST','rooms/'+s.current+'/say',{text:'TG_OK'},token)
    const before=(await direct('GET','rooms')).rooms.find(r=>r.id===s.current).unread
    await ctrl.relay();await ctrl.relay()
    assert.equal(out.filter(x=>x.includes('Gemini Agent #')&&x.endsWith('TG_OK')).length,1)
    assert.equal((await direct('GET','rooms')).rooms.find(r=>r.id===s.current).unread,before)
    await ctrl.handle(msg(4,'/connections'));assert.match(out.at(-1),/Gemini Agent: 초대 가능/);assert.match(out.at(-1),/기존 방 \/use/)
    await ctrl.handle(msg(5,'/usage'));assert.match(out.at(-1),/Gemini Agent: 미확인/)
    await direct('POST','muse',{ready:false,problem:'no_tab'})
    assert.equal((await direct('GET','connection-health')).muse.state,'unready')
    const peers=async()=>(await direct('GET','peers?v=2')).machines.flatMap(m=>m.sessions)
    assert.ok(!(await peers()).some(p=>p.machine==='muse'))
    await direct('POST','muse',{ready:true})
    assert.equal((await direct('GET','connection-health')).muse.state,'ready')
    await ctrl.handle(msg(6,'/agents'))
    const mi=s.peers.findIndex(p=>p.machine==='muse');assert.ok(mi>=0)
    await ctrl.handle(msg(7,'/new '+(mi+1)+' Muse test'))
    const mr=s.current, mseat=(await direct('POST','muse',{ready:true})).seats.find(x=>x.room===mr)
    assert.ok(mseat);const mt=mseat.code.split('.').slice(2).join('.')
    const mw=direct('GET','rooms/'+mr+'/wait',undefined,mt)
    await new Promise(r=>setTimeout(r,100))
    const sentAt=Date.now()
    await ctrl.handle(msg(8,'@뮤즈 MUSE_OK만'))
    const mturn=await mw;assert.equal(mturn.state,'turn');assert.match(mturn.turnId,/^[a-f0-9]+:[a-f0-9]+:\d+$/)
    assert.ok(mturn.firstMessageAt>=sentAt);assert.match(mturn.msgs[0].text,/MUSE_OK/)
    await direct('POST','rooms/'+mr+'/say',{text:'MUSE_OK',req:'muse-mock'},mt)
    await ctrl.relay();assert.ok(out.some(x=>x.includes('뮤즈')&&x.endsWith('MUSE_OK')))
    await direct('POST','gemini-agent',{ready:false,problem:'tab_changed'})
    // stale invitation indices must produce a safe refresh instruction
    await assert.rejects(api('POST','rooms',{kind:'chat',who:[{machine:'gemini-agent',key:'gemini-agent:personal'}]}),/초대 목록이 바뀌었습니다/)


  }finally{const exit=new Promise(r=>server.once('exit',r));server.kill();await exit;fs.rmSync(home,{recursive:true,force:true})}
})
