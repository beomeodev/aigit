import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import {spawn} from 'node:child_process'
import {normalizeEvent,reportText,eventKey,PREFIX} from '../pickle-slack-common.mjs'
import {makeSpool,onEnvelope,verify,socketURL} from '../pickle-slack-bridge.mjs'
import {createController,localApi} from '../telegram-bridge.mjs'
const c={team:'TTEST001',channel:'CTEST001',user:'UTEST001',appToken:'xapp-test',botToken:'xoxb-test',since:1700000000}
const ev={type:'message',channel:c.channel,channel_type:'group',user:c.user,ts:'1700000001.000001',text:PREFIX+'\n테스트 보고 @all'}
const payload={type:'event_callback',team_id:c.team,event:ev}
const envelope={type:'events_api',envelope_id:'one',payload}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
test('Slack event restricted to workspace, private channel, sender and explicit report prefix',()=>{
 assert.equal(normalizeEvent(payload,c).text,ev.text)
 for(const changed of [{channel:'COTHER01'},{user:'UOTHER01'},{subtype:'message_changed'},{bot_id:'BOTHER01'},{channel_type:'channel'},{text:'CROWN_PICKLE_REQUEST request'},{ts:'1699999999.000000'},{text:PREFIX+'\n'+'x'.repeat(6000)}])assert.equal(normalizeEvent({...payload,event:{...ev,...changed}},c),null)
 assert.equal(normalizeEvent({...payload,team_id:'TOTHER01'},c),null);assert.equal(reportText(PREFIX+'\n  '),null)
})
test('Pickle literal newline and optional dollar prefix are accepted, unrelated text remains ignored',()=>{
 for(const text of [PREFIX+'\nPICKLE_BRIDGE_OK',PREFIX+'\r\nPICKLE_BRIDGE_OK',PREFIX+' PICKLE_BRIDGE_OK',PREFIX+'\\nPICKLE_BRIDGE_OK','$'+PREFIX+'\\nPICKLE_BRIDGE_OK']){
  assert.equal(reportText(text),'PICKLE_BRIDGE_OK')
  assert.equal(normalizeEvent({...payload,event:{...ev,text}},c)?.text,text)
 }
 for(const text of [PREFIX+'X\nPICKLE_BRIDGE_OK','hello '+PREFIX+'\nPICKLE_BRIDGE_OK','$$'+PREFIX+'\\nPICKLE_BRIDGE_OK',PREFIX+'\\n',PREFIX+'\n'+'x'.repeat(5801)])assert.equal(reportText(text),null)
 assert.equal(normalizeEvent({...payload,event:{...ev,user:'UOTHER01',text:'$'+PREFIX+'\\nPICKLE_BRIDGE_OK'}},c),null)
})
test('Slack verification rejects wrong workspace and public/shared channels; only official WSS URL',async()=>{
 const good=async(method)=>method==='auth.test'?{team_id:c.team,bot_id:'BTEST001',user_id:'UBOT001'}:{channel:{id:c.channel,is_private:true,is_member:true}}
 assert.equal(await verify(c,good),true)
 for(const change of [{is_private:false},{is_member:false},{is_shared:true},{is_ext_shared:true},{is_archived:true}])await assert.rejects(verify(c,async(method)=>method==='auth.test'?good(method):{channel:{id:c.channel,is_private:true,is_member:true,...change}}))
 await assert.rejects(verify(c,async()=>({team_id:'TOTHER01',bot_id:'BTEST001'})))
 assert.match(socketURL('wss://wss-01.slack.com/link?ticket=test'),/^wss:/);for(const url of ['https://slack.com','wss://slack.com.evil.test','wss://evil.test','wss://user:pw@wss.slack.com'])assert.throws(()=>socketURL(url))
})
test('Durable spool queued before acknowledgement, duplicate and local failure/retry',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'crown-slack-'));try{let s=makeSpool(c,{home,limit:1}),acks=[];const ack=v=>{assert.equal(s.size(),1);acks.push(v)};assert.equal(onEnvelope(envelope,c,s,ack),'queued');assert.equal(onEnvelope({...envelope,envelope_id:'retry'},c,s,ack),'queued');assert.equal(s.size(),1);assert.equal(onEnvelope({...envelope,payload:{...payload,event:{...ev,ts:'1700000002.000001'}}},c,s,ack),'queue_full');assert.equal(acks.length,2);await assert.rejects(s.flush(async()=>{throw Error('local down')}));assert.equal(s.size(),1);s=makeSpool(c,{home});let got=[];await s.flush(async e=>got.push(e));assert.equal(got.length,1);assert.equal(eventKey(got[0]),eventKey(normalizeEvent(payload,c)));assert.equal(s.size(),0)}finally{fs.rmSync(home,{recursive:true,force:true})}
})
test('real owner-only AIGIT report room + mocked Telegram; no wake, duplicate after restart, no third-party access',{timeout:30000},async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'crown-pickle-'));const r=net.createServer();await new Promise(ok=>r.listen(0,'127.0.0.1',ok));const port=r.address().port;await new Promise(ok=>r.close(ok));const base='http://127.0.0.1:'+port+'/api/';let child,owner,plugin,room
 const start=async()=>{child=spawn(process.execPath,[path.resolve(import.meta.dirname,'../server.mjs')],{env:{...process.env,AGENTTALK_HOME:home,AGENTTALK_PORT:String(port),AGENTTALK_NO_AUTOUPDATE:'1',AGENTTALK_NO_OFFICE:'1',AGENTTALK_LOCAL_PEERS:'python'},stdio:'ignore'});for(let i=0;i<100;i++){try{if((await fetch(base+'hello')).ok){owner=fs.readFileSync(path.join(home,'owner.token'),'utf8').trim();plugin=fs.readFileSync(path.join(home,'plugin.token'),'utf8').trim();return}}catch{}await sleep(100)}throw Error('startup failed')}
 const stop=async()=>{if(child&&!child.killed){const done=new Promise(ok=>child.once('exit',ok));child.kill();await done}}
 const request=async(method,ep,body,token=owner)=>{const r=await fetch(base+ep,{method,headers:{'x-agenttalk':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,j:await r.json()}}
 const api=async(...a)=>{const r=await request(...a);assert.equal(r.status,200,JSON.stringify(r.j));return r.j}
 try{await start();const init={action:'init',team:c.team,channel:c.channel,user:c.user};assert.equal((await request('POST','pickle-slack',init,plugin)).status,403);room=(await api('POST','pickle-slack',init)).room;assert.equal((await api('POST','pickle-slack',init)).room,room);fs.writeFileSync(path.join(home,'pickle-slack.json'),JSON.stringify({...c,room}),{mode:0o600});
 const config={botId:101,userId:42,chatId:42,offset:1},state={botId:101,userId:42,offset:1,current:null,watch:{},peers:[]},out=[];const telegram=createController({config,state,save(){},pace:async()=>{},api:localApi((url,opts)=>fetch(base+url.split('/api/')[1],opts),path.join(home,'owner.token')),bot:async(_,b)=>out.push(b.text)});await telegram.handle({update_id:1,message:{text:'/use '+room,chat:{id:42,type:'private'},from:{id:42,is_bot:false}}});assert.ok(state.watch[room]===0);
 const e=normalizeEvent({...payload,event:{...ev,text:'$'+PREFIX+'\\n테스트 보고 @all'}},c),b={action:'ingest',room,event:e};assert.equal((await request('POST','pickle-slack',b,plugin)).status,403);assert.equal((await request('POST','pickle-slack',{...b,event:{...e,channel:'COTHER01'}})).status,403);assert.equal((await request('POST','rooms/'+room+'/plugins',{on:true})).status,403);assert.equal((await request('POST','rooms/'+room+'/add',{who:[{machine:'tool',name:'other'}]})).status,403);assert.equal((await request('POST','rooms/'+room+'/tell',{text:'hello'})).status,403);
 assert.equal((await api('POST','pickle-slack',b)).duplicate,false);assert.equal((await api('POST','pickle-slack',b)).duplicate,true);const view=await api('GET','rooms/'+room+'?peek=1');assert.equal(view.messages.length,1);assert.equal(view.messages[0].kind,'talk');assert.match(view.messages[0].text,/발신 주체 별도 인증되지 않음/);assert.equal(view.turn,null);await telegram.relay();await telegram.relay();assert.equal(out.filter(x=>x.includes('테스트 보고 @all')).length,1);await stop();await start();assert.equal((await api('POST','pickle-slack',b)).duplicate,true);assert.equal((await api('GET','rooms/'+room+'?peek=1')).messages.length,1);await api('POST','rooms/'+room+'/archive',{on:true});assert.equal((await request('POST','pickle-slack',{...b,event:{...e,ts:'1700000003.000001'}})).status,409);assert.equal((await request('POST','pickle-slack',init)).status,409)
 }finally{await stop();fs.rmSync(home,{recursive:true,force:true})}
})
