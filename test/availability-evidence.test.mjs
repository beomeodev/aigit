import {test} from 'node:test'
import assert from 'node:assert/strict'
import {recordBridgeOutcome,latestBridgeOutcomes} from '../availability-evidence.mjs'
test('F42 explicit native outcomes only, latest failure does not replace last verified time',()=>{
 const a={},b={}
 const codex={machine:'toolrun',harness:'codex'}
 recordBridgeOutcome(a,codex,'verified',10)
 recordBridgeOutcome(a,codex,'failed',20)
 recordBridgeOutcome(b,codex,'verified',15)
 recordBridgeOutcome(b,{machine:'tool',harness:'codex'},'verified',99)
 recordBridgeOutcome(b,{machine:'muse'},'thinking',100)
 const out=latestBridgeOutcomes([a,b])
 assert.deepEqual(out,{codex:{status:'failed',at:20,lastVerifiedAt:15}})
 assert.equal(latestBridgeOutcomes([{messages:[{kind:'talk',text:'hello'}]}]).codex,undefined)
})
