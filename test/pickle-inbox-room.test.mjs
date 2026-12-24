import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as R from '../room.mjs'
import {inboxRoomBridge,ECHO_ID} from '../pickle-inbox-room.mjs'
import {randomUUID} from 'node:crypto'
test('dedicated room cutover, owner request correlates exactly once across restart',async()=>{
 const rooms=new Map(),jobs=new Map([[ECHO_ID,{id:ECHO_ID,state:'answered',answer:'F62-PICKLE-E2E-OK'}]])
 let n=0
 const call=async(action,b)=>{if(action==='status')return {lastPoll:Date.now(),jobs:[...jobs.values()]};if(action==='result')return jobs.get(b.id);if(action==='enqueue'){n++;jobs.set(b.id,{id:b.id,state:'pending',text:b.text})}}
 const make=()=>inboxRoomBridge({rooms,R,save:()=>{},bump:()=>{},call,enabled:()=>true})
 let bridge=make();await bridge.tick();const r=[...rooms.values()][0],p=r.people[0]
 assert.equal(bridge.target(r),p.id)
 const id=randomUUID();R.chatTell(r,'test only');const m=r.messages.at(-1);Object.assign(m,{crownDirectId:id,crownDirectTarget:p.id,crownDirectOutcome:{state:'registered'}})
 await bridge.tick();assert.equal(n,1);assert.match(jobs.get(id).text,/room_owner_direct/)
 bridge=make();await bridge.tick();assert.equal(n,1)
 jobs.get(id).state='claimed';await bridge.tick();assert.equal(m.crownDirectOutcome.state,'awaiting_reply')
 Object.assign(jobs.get(id),{state:'answered',answer:'OK'});await bridge.tick();assert.deepEqual(m.crownDirectOutcome,{state:'answered',replyN:r.messages.at(-1).n});assert.equal(r.messages.at(-1).text,'OK')
 await bridge.tick();assert.equal(n,1);assert.equal(rooms.size,1)
})
test('lost enqueue response never replays and unverified echo never provisions room',async()=>{
 const rooms=new Map();let proof=false,calls=0;const id=randomUUID()
 const call=async(op,b)=>{if(op==='status')return {lastPoll:Date.now(),jobs:[]};if(op==='result'&&b.id===ECHO_ID)return {state:'answered',answer:proof?'F62-PICKLE-E2E-OK':'wrong'};if(op==='enqueue'){calls++;throw Error('lost')}throw Error('missing')}
 const make=()=>inboxRoomBridge({rooms,R,save:()=>{},bump:()=>{},call,enabled:()=>true})
 let x=make();await x.tick();assert.equal(rooms.size,0);proof=true;await x.tick();const r=[...rooms.values()][0],p=r.people[0];R.chatTell(r,'one');Object.assign(r.messages.at(-1),{crownDirectId:id,crownDirectTarget:p.id,crownDirectOutcome:{state:'registered'}});await x.tick();x=make();await x.tick();assert.equal(calls,1)
})
