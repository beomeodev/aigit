import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as R from '../room.mjs'
function room(){const r=R.newChat({who:[{name:'A',machine:'toolrun'},{name:'B',machine:'toolrun'},{name:'C',machine:'toolrun'}]});for(const p of r.people)R.chatJoin(r,p);return r}
test('selected group target receives exact text without mention routing or chained wake',()=>{
 const r=room(),[a,b,c]=r.people
 R.chatTellTargets(r,'@B @all test',{requestId:'test',targets:[a.id],selection:'selected',intent:'direct'})
 assert.deepEqual(Object.keys(r.active),[a.id]);assert.equal(R.chatWaitFor(r,b).state,'wait')
 assert.equal(R.chatWaitFor(r,a).msgs[0].text,'@B @all test')
 assert.throws(()=>R.chatTell(r,'interference'))
 R.chatSay(r,a,'@B answer');assert.equal(R.chatWaitFor(r,b).state,'wait');assert.equal(R.chatWaitFor(r,c).state,'wait')
 assert.equal(r.messages.find(m=>m.crownGroup).crownGroup.outcomes[a.id].state,'answered')
 R.chatTell(r,'@B later');assert.ok(R.chatWaitFor(r,b).msgs.every(m=>m.text!=='@B @all test'))
})
test('opinion turn only wakes supplied live targets; reply, pass and no cross wake',()=>{
 const r=room(),[a,b,c]=r.people;R.chatLeave(r,c)
 R.chatTellTargets(r,'who can help?',{requestId:'test',targets:[a.id,b.id],selection:'all',intent:'opinion'})
 assert.deepEqual(Object.keys(r.active).sort(),[a.id,b.id].sort())
 assert.match(R.chatWaitFor(r,a).msgs[0].text,/의견 수집 · 실행 금지/)
 assert.match(R.chatWaitFor(r,b).msgs[0].text,/who can help/)
 R.chatSay(r,a,'@B answer');R.chatPass(r,b)
 const o=r.messages.find(m=>m.crownGroup).crownGroup.outcomes
 assert.equal(o[a.id].state,'answered');assert.equal(o[b.id].state,'failed');assert.equal(r.turn,null);assert.equal(Object.keys(r.active).length,0)
})
