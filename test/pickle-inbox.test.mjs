import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {init,inbox,listener} from '../pickle-inbox.mjs'
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pickle-inbox-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));init(dir);let n=1_000_000;const create=()=>inbox({dir,now:()=>n});return {dir,create,advance:ms=>n+=ms,creds:JSON.parse(fs.readFileSync(path.join(dir,'credentials.json')))}}
const job=()=>({id:randomUUID(),text:'F59 echo only',ttlMinutes:10})
test('durable single claim, exact result, idempotent enqueue and reply',t=>{
 const f=fixture(t),s=f.create(),j=job()
 assert.equal(s.owner('enqueue',j).state,'pending')
 assert.equal(s.owner('enqueue',j).state,'pending')
 assert.throws(()=>s.owner('enqueue',{...j,text:'other'}),/id_conflict/)
 const {job:x}=s.worker('claim',{});assert.equal(x.id,j.id)
 const restarted=f.create();assert.equal(restarted.worker('claim',{}).blocked,true)
 const reply={id:j.id,claim:x.claim,answer:'F59 OK'}
 assert.throws(()=>restarted.worker('reply',{...reply,claim:'0'.repeat(64)}),/invalid_receipt/)
 assert.equal(restarted.worker('reply',reply).state,'answered')
 assert.equal(restarted.worker('reply',reply).duplicate,true)
 assert.throws(()=>restarted.worker('reply',{...reply,answer:'different'}),/receipt_conflict/)
 assert.equal(f.create().owner('result',{id:j.id}).answer,'F59 OK')
})
test('expiration and cancellation never replay external actions',t=>{
 const f=fixture(t),s=f.create(),a=job(),b=job()
 s.owner('enqueue',a);s.owner('enqueue',b);s.owner('cancel',{id:b.id})
 s.worker('claim',{});assert.throws(()=>s.owner('cancel',{id:a.id}),/already_claimed/)
 f.advance(600001);assert.equal(s.worker('claim',{}).blocked,true)
 assert.equal(s.owner('result',{id:a.id}).state,'uncertain')
 const c=job();s.owner('enqueue',c)
 assert.equal(s.worker('claim',{}).blocked,true)
 s.owner('abandon',{id:a.id})
 assert.equal(s.worker('claim',{}).job.id,c.id)
 assert.equal(s.owner('result',{id:b.id}).state,'cancelled')
})
test('unclaimed expired jobs are never returned',t=>{
 const f=fixture(t),s=f.create(),j=job();s.owner('enqueue',j);f.advance(600001)
 assert.equal(s.worker('claim',{}).job,null)
 assert.equal(s.owner('result',{id:j.id}).state,'expired')
})
test('worker HTTP capability cannot inspect arbitrary jobs, enqueue, cancel or use owner key',async t=>{
 const f=fixture(t),s=f.create(),j=job();s.owner('enqueue',j)
 const server=listener(s,'worker');await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close()})
 const call=async(action,key,b={})=>fetch('http://127.0.0.1:'+server.address().port+'/'+action,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(b)})
 assert.equal((await call('claim',f.creds.owner)).status,401)
 assert.equal((await call('peek',f.creds.owner)).status,401)
 assert.deepEqual(await (await call('peek',f.creds.worker)).json(),{available:true,blocked:false})
 for(const op of ['status','enqueue','result','cancel','abandon'])assert.equal((await call(op,f.creds.worker)).status,403)
 const {job:x}=await (await call('claim',f.creds.worker)).json()
 assert.equal(x.id,j.id)
 assert.equal((await call('reply',f.creds.worker,{id:x.id,claim:x.claim,answer:'OK'})).status,200)
 assert.equal(s.owner('result',{id:j.id}).answer,'OK')
})

test('peek is read-only, metadata-free, respects expiry and uncertain claims',t=>{
 const f=fixture(t),s=f.create(),a=job(),b=job(),file=path.join(f.dir,'queue.json')
 const unchanged=expected=>{const before=fs.readFileSync(file);assert.deepEqual(s.worker('peek',{}),expected);assert.deepEqual(fs.readFileSync(file),before)}
 unchanged({available:false,blocked:false})
 s.owner('enqueue',a);unchanged({available:true,blocked:false});unchanged({available:true,blocked:false})
 assert.throws(()=>s.worker('peek',{id:a.id}),/not_allowed/)
 s.worker('claim',{});s.owner('enqueue',b);unchanged({available:false,blocked:true})
 f.advance(600001);unchanged({available:false,blocked:true})
 assert.equal(s.owner('result',{id:a.id}).state,'uncertain')
 s.owner('abandon',{id:a.id});unchanged({available:false,blocked:false})
 s.owner('enqueue',job());unchanged({available:true,blocked:false})
})
