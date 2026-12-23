import test from 'node:test'
import assert from 'node:assert/strict'
import {enqueue,deliveryResult,claim,complete,eventKey} from '../guest-event-queue.mjs'
test('durable cursor, stable ID, retry, accepted != completed, atomic claim',()=>{
 const c={outbox:{}},s={gid:'dots',salt:'a',seen:{room:0}},r={id:'room',messages:[{n:1},{n:2},{n:3}]}
 assert.equal(enqueue(c,'sub',s,r,m=>m.n!==2,100),true)
 assert.equal(s.seen.room,3);assert.equal(Object.keys(c.outbox).length,2)
 const recovered=JSON.parse(JSON.stringify(c)),key=eventKey('dots','a','room',1),e=recovered.outbox[key]
 assert.equal(enqueue(recovered,'sub2',{...s,seen:{room:0}},r,m=>m.n!==2,200),true);assert.equal(Object.keys(recovered.outbox).length,2)
 e.attempts=1;deliveryResult(e,{status:503},100);assert.equal(e.nextAt,2100)
 e.attempts++;deliveryResult(e,{ok:true},2100);assert.equal(e.state,'accepted')
 assert.equal(claim(e,2200),true);assert.equal(claim(e,2300),false)
 deliveryResult(e,{ok:true},2400);assert.equal(e.state,'claimed')
 complete(e,12,2500);assert.equal(claim(e,2600),false);assert.equal(e.replyN,12)
})
test('permanent errors retained, revoked subscription pauses rather than erasing',()=>{
 const e={state:'queued',attempts:1};deliveryResult(e,{status:410},1);assert.equal(e.state,'paused')
 const f={state:'queued',attempts:1};deliveryResult(f,{status:400},1);assert.equal(f.state,'failed');assert.equal(claim(f,2),true)
})
