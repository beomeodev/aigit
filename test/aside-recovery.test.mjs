import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {asideWatchdog} from '../aside-recovery.mjs'
function fixture(t,allowRunning=false){
 const dir=mkdtempSync(join(tmpdir(),'aside-watchdog-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let at=1000000,ready=false,busy=false,active=false,present=false,problem='aside_profile',signal=true,launches=0,checks=0
 const file=join(dir,'recovery.json')
 const opts={file,allowRunning:()=>allowRunning,now:()=>at,supported:true,observe:()=>({active,bridges:[0,1].map(()=>({seen:signal?at:0,checkedAt:at,ready,busy,problem}))}),inspect:()=>{checks++;return present},launch:()=>{launches++}}
 let w=asideWatchdog(opts)
 return {tick:(ms=0)=>{at+=ms;w.tick();return w.snapshot()},set:v=>{if('ready'in v)ready=v.ready;if('busy'in v)busy=v.busy;if('active'in v)active=v.active;if('present'in v)present=v.present;if('problem'in v)problem=v.problem;if('signal'in v)signal=v.signal},count:()=>launches,checks:()=>checks,restart:()=>{w=asideWatchdog(opts)}}
}
test('natural reconnect within grace never launches, records recovery',t=>{
 const f=fixture(t);assert.equal(f.tick().state,'grace');f.tick(30000);f.set({ready:true})
 assert.equal(f.tick(10000).state,'recovered');assert.equal(f.count(),0);assert.equal(f.checks(),0)
})
test('both fresh failures, grace and two absence checks; cooldown persists after process restart',t=>{
 const f=fixture(t);f.tick();f.tick(60000);assert.equal(f.count(),0)
 assert.equal(f.tick(10000).state,'launch_requested');assert.equal(f.count(),1)
 f.restart();f.tick();f.tick(60000);assert.equal(f.tick(10000).state,'cooldown');assert.equal(f.count(),1)
 f.tick(900000);f.tick(10000);assert.equal(f.count(),2)
 f.tick();f.tick(900000);assert.equal(f.tick(10000).state,'cooldown');assert.equal(f.count(),2)
})
test('existing application, drafts, busy turns and stopped bridges do not trigger',t=>{
 const f=fixture(t);f.set({present:true});f.tick();assert.equal(f.tick(60000).state,'manual')
 f.set({present:false,problem:'draft'});f.tick(60000);assert.equal(f.count(),0)
 f.set({problem:'aside_profile',active:true});assert.equal(f.tick(60000).state,'paused')
 f.set({active:false,busy:true});assert.equal(f.tick(60000).state,'paused')
 f.set({busy:false,signal:false});assert.equal(f.tick(60000).state,'paused');assert.equal(f.count(),0)
})

test('opt-in managed mode activates an existing app only after grace and repeated observations',t=>{
 const f=fixture(t,true);f.set({present:true});f.tick();f.tick(60000);assert.equal(f.count(),0)
 assert.equal(f.tick(10000).state,'launch_requested');assert.equal(f.count(),1)
 f.set({active:true});assert.equal(f.tick(60000).state,'paused');assert.equal(f.count(),1)
})
