import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pickleWindow,pickleObservation} from '../pickle-quota.mjs'
const now=Date.UTC(2026,11,20,14,44),reset_at='2026-12-20T19:00:00Z'
const credit={kind:'credits',period:'day',allowance:200,used:50,remaining:150,exhausted:false,reset_at}
const event=data=>({event:'usage',data})
test('F43 passive pickle event preserves real denominator and rejects ambiguity',()=>{
 const w=pickleWindow(event(credit),now)
 assert.equal(w.remaining,75);assert.equal(w.resetAt,Date.parse(reset_at));assert.equal(w.source,'pickle-event')
 assert.equal(pickleWindow(event({...credit,remaining:170}),now),null)
 assert.equal(pickleWindow(event({...credit,period:'week'}),now),null)
 assert.equal(pickleWindow(event({...credit,reset_at:'2026-12-21 04:00'}),now),null)
 assert.equal(pickleWindow(event({kind:'plan',credits:credit}),now).remaining,75)
 assert.equal(pickleWindow(event({kind:'energy',pct:90}),now),null)
})
test('F43 owner display observation only, persists and expires, rejects raw unknown fields',t=>{
 const home=mkdtempSync(join(tmpdir(),'pickle-quota-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 let at=now;const q=pickleObservation(home,()=>at),w=pickleWindow(event(credit),at)
 assert.throws(()=>q.accept({...w,private:'secret'}));assert.equal(q.accept(w),true);assert.equal(q.accept(w),false)
 const input=[{id:'pickle',quota:{windows:[]}},{id:'codex',quota:{windows:[]}}]
 assert.equal(q.merge(input)[0].quota.windows[0].fresh,true)
 assert.equal(input[0].quota.windows.length,0)
 at+=31*60000;assert.equal(pickleObservation(home,()=>at).merge(input)[0].quota.windows[0].fresh,false)
})

test('F43 quota-only listener consumes usage events without sending messages',async()=>{
 const {collectPickleQuota}=await import('../pickle-quota.mjs')
 const published=[],client={async *events(){yield {event:'chat',data:{text:'private'}};yield event(credit);yield event({...credit,remaining:100})}}
 assert.equal(await collectPickleQuota(client,{once:true,publish:async w=>published.push(w),now:()=>now}),1)
 assert.equal(published[0].remaining,75)
 assert.equal(await collectPickleQuota({async *events(){yield {event:'chat',data:{}}}},{publish:async()=>assert.fail(),now:()=>now}),0)
})
