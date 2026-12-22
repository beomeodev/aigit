import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {asideWatchdog,restartAside,recoveryEvidence} from '../aside-recovery.mjs'
function fixture(t,allowRunning=false){
 const dir=mkdtempSync(join(tmpdir(),'aside-watchdog-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let at=1000000,ready=false,busy=false,active=false,present=false,problem='aside_profile',signal=true,launches=0,checks=0,restarts=0
 const file=join(dir,'recovery.json')
 const opts={file,allowRunning:()=>allowRunning,now:()=>at,supported:true,observe:()=>({active,bridges:[0,1].map(()=>({seen:signal?at:0,checkedAt:at,ready,busy,problem}))}),inspect:()=>{checks++;return present},launch:()=>{launches++},restart:async({guard})=>{if(!guard())throw Error('unsafe');restarts++}}
 let w=asideWatchdog(opts)
 return {tick:(ms=0)=>{at+=ms;w.tick();return w.snapshot()},set:v=>{if('ready'in v)ready=v.ready;if('busy'in v)busy=v.busy;if('active'in v)active=v.active;if('present'in v)present=v.present;if('problem'in v)problem=v.problem;if('signal'in v)signal=v.signal},count:()=>launches,restarts:()=>restarts,snapshot:()=>w.snapshot(),checks:()=>checks,restart:()=>{w=asideWatchdog(opts)}}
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

test('persistent dual window error escalates once after non-destructive open and never while active',async t=>{
 const f=fixture(t,true);f.set({present:true,problem:'aside_window'})
 f.tick();f.tick(60000);f.tick(10000);assert.equal(f.count(),1)
 f.tick(10000);f.tick(60000);assert.equal(f.restarts(),0)
 assert.equal(f.tick(20000).state,'restart_requested')
 await new Promise(r=>setImmediate(r));assert.equal(f.restarts(),1);assert.equal(f.snapshot().state,'restart_launched')
 f.tick(10000);f.tick(60000);f.tick(10000);assert.equal(f.restarts(),1)
 f.set({ready:true});assert.equal(f.tick(10000).state,'recovered')
})
test('profile errors, active work and stale probes do not escalate to quit',async t=>{
 const f=fixture(t,true);f.set({present:true});f.tick();f.tick(60000);f.tick(10000);f.tick(10000);f.tick(90000)
 assert.equal(f.restarts(),0)
 f.set({problem:'aside_window',active:true});f.tick(60000);assert.equal(f.snapshot().state,'paused')
 f.set({active:false,signal:false});f.tick(60000);assert.equal(f.restarts(),0)
})
test('graceful restart waits for actual GUI exit before plain launch; refuses if still running',async()=>{
 let running=true,order=[];await restartAside({inspect:()=>running,quit:async()=>{order.push('quit')},delay:async()=>{running=false},launch:async()=>{order.push('open')}})
 assert.deepEqual(order,['quit','open'])
 running=true;order=[];await assert.rejects(restartAside({inspect:()=>running,quit:async()=>order.push('quit'),delay:async()=>{},launch:async()=>order.push('open')}),/app_not_quit/)
 assert.deepEqual(order,['quit'])
 order=[];await assert.rejects(restartAside({inspect:()=>true,guard:()=>false,quit:async()=>order.push('quit')}),/restart_not_safe/);assert.deepEqual(order,[])
})

test('public recovery evidence retains existing CROWN states and exact escalation phase',()=>{
 const a=recoveryEvidence({state:'restart_launched',since:null,events:[{at:1,state:'restart_requested'},{at:2,state:'restart_failed'}]})
 assert.equal(a.state,'launch_requested');assert.equal(a.phase,'restart_launched')
 assert.deepEqual(a.events.map(e=>[e.state,e.phase]),[['launch_requested','restart_requested'],['launch_failed','restart_failed']])
})
