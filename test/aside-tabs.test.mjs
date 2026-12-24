import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {seedManagedTabs,managedTabRepair} from '../aside-tabs.mjs'
function fixture(t,id='muse'){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'managed-tabs-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const chatURL=id==='muse'?'https://muse.ai/':'https://gemini.google.com/agent',quotaURL=id==='muse'?chatURL:'https://gemini.google.com/usage'
 let at=1000000,serial=0,tabs=[{targetId:'chat',url:chatURL},{targetId:'quota',url:quotaURL}],opens=[],bound=[],bindOK=true,clean=false
 const tags=new Map(),scope=t=>({url:()=>t.url,evaluate:async(fn,arg)=>{
  if(typeof arg==='string')return tags.get(t.targetId)===arg
  tags.set(t.targetId,arg.value);return true
 }})
 const repl={run:async body=>new Function('listBrowserTabs','attachBrowserTab','return (async()=>{'+body+'})()')(async()=>tabs.map(x=>({...x})),async target=>scope(tabs.find(x=>x.targetId===target)))}
 const opts={home,supported:true,now:()=>at,delay:async()=>{},isCleanMuse:async()=>clean,open:url=>{opens.push(url);tabs.push({targetId:'new'+(++serial),url})},bind:async(id,b)=>{bound.push(b);if(!bindOK)return false;fs.writeFileSync(path.join(home,'browser-quota-tab-'+id+'.json'),JSON.stringify(b));return true}}
 const setup=()=>seedManagedTabs(id,'chat','quota',{home,repl,supported:true})
 let repair=managedTabRepair(id,repl,opts)
 return {setup,home,opens,bound,tags,repair:()=>repair({force:true}),restart:()=>{repair=managedTabRepair(id,repl,opts)},set:v=>{tabs=v},setBind:v=>{bindOK=v},setClean:v=>{clean=v},tick:ms=>{at+=ms},chatURL,quotaURL}
}
test('explicit Muse pair is preserved and initially rebound without new tabs',async t=>{
 const f=fixture(t);await f.setup();let r=await f.repair()
 assert.equal(r.chat,'chat');assert.equal(r.quotaUpdated,true);assert.deepEqual(f.opens,[]);assert.equal(f.bound[0].targetId,'quota')
 r=await f.repair();assert.equal(r.quotaUpdated,false);assert.equal(f.bound.length,1)
})
test('both closed tabs are recreated and rebound once; persisted after process restart',async t=>{
 const f=fixture(t);await f.setup();f.set([])
 const r=await f.repair();assert.equal(r.chat,'new1');assert.equal(r.quotaUpdated,true);assert.deepEqual(f.opens,[f.chatURL,f.quotaURL]);assert.equal(f.bound[0].targetId,'new2')
 f.restart();assert.equal((await f.repair()).chat,'new1');assert.equal(f.opens.length,2)
})
test('only missing quota recreated, failed parse retries same reserved tab',async t=>{
 const f=fixture(t);await f.setup();f.set([{targetId:'chat',url:f.chatURL}]);f.setBind(false)
 let r=await f.repair();assert.equal(r.chat,'chat');assert.equal(r.quotaPending,true);assert.equal(f.opens.length,1)
 f.restart();f.setBind(true);r=await f.repair();assert.equal(r.quotaUpdated,true);assert.equal(f.opens.length,1);assert.equal(f.bound[1].targetId,'new1')
})
test('unknown Muse tabs never guessed; restored unique role tags recover changed IDs',async t=>{
 const f=fixture(t);await f.setup();f.set([{targetId:'a',url:f.chatURL},{targetId:'b',url:f.quotaURL}])
 assert.equal((await f.repair()).problem,'multiple_tabs');assert.equal(f.opens.length,0)
 f.tags.set('a',f.tags.get('chat'));f.tags.set('b',f.tags.get('quota'))
 const r=await f.repair();assert.equal(r.chat,'a');assert.equal(r.quotaUpdated,true);assert.equal(f.bound[0].targetId,'b');assert.equal(f.opens.length,0)
})
test('Gemini unique exact paths recover IDs; multiple candidates fail closed',async t=>{
 const f=fixture(t,'gemini-agent');await f.setup();f.set([{targetId:'a',url:f.chatURL},{targetId:'b',url:f.quotaURL}])
 assert.equal((await f.repair()).chat,'a');assert.equal(f.bound[0].targetId,'b');assert.equal(f.opens.length,0)
 f.set([{targetId:'a',url:f.chatURL},{targetId:'c',url:f.quotaURL},{targetId:'d',url:f.quotaURL}]);assert.equal((await f.repair()).problem,'multiple_tabs');assert.equal(f.opens.length,0)
})
test('known tab on wrong page is not navigated and durable open budget limits repeated loss',async t=>{
 const f=fixture(t);await f.setup();f.set([{targetId:'chat',url:'https://muse.ai/other'}])
 assert.equal((await f.repair()).problem,'tab_changed');assert.equal(f.opens.length,0)
 f.set([]);await f.repair();f.set([]);f.restart();await f.repair();assert.equal(f.opens.length,4)
 f.set([]);f.restart();assert.equal((await f.repair()).problem,'no_tab');assert.equal(f.opens.length,4)
})

test('sole untagged restored Muse root is reused only with positive clean idle chat evidence',async t=>{
 const f=fixture(t);await f.setup();f.set([{targetId:'restored',url:f.chatURL}])
 assert.equal((await f.repair()).problem,'multiple_tabs');assert.equal(f.opens.length,0)
 f.setClean(true);const r=await f.repair();assert.equal(r.chat,'restored');assert.equal(r.quotaUpdated,true);assert.deepEqual(f.opens,[f.quotaURL])
})
test('tagged Gemini chat wins over duplicate exact route without closing any tab',async t=>{
 const f=fixture(t,'gemini-agent');await f.setup();f.set([{targetId:'a',url:f.chatURL},{targetId:'b',url:f.chatURL}]);f.tags.set('a',f.tags.get('chat'))
 const r=await f.repair();assert.equal(r.chat,'a');assert.equal(r.quotaUpdated,true);assert.deepEqual(f.opens,[f.quotaURL])
})


test('Muse quota failure must not block a verified, separately pinned chat; cached chat failure stays failed',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'managed-quota-fail-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const file=path.join(home,'aside-managed-muse.json')
 fs.writeFileSync(file,JSON.stringify({version:1,account:'u0',chat:'chat',quota:'quota',opens:[]}))
 let now=100000,tabs=[{targetId:'chat',url:'https://muse.ai/thread/abc'},{targetId:'quota',url:'https://muse.ai/other'}]
 const repl={run:async()=>tabs}
 const r=managedTabRepair('muse',repl,{home,supported:true,now:()=>now,chatOnlyOnQuotaFailure:true})
 let result=await r()
 assert.equal(result.chat,'chat');assert.equal(result.quotaProblem,'tab_changed');assert.equal(result.quotaPending,true);assert.equal(result.problem,undefined)
 assert.equal((await r()).quotaProblem,'tab_changed')
 now+=61000;tabs=[{targetId:'chat',url:'https://muse.ai/other'}]
 assert.equal((await r()).problem,'tab_changed')
 assert.equal((await r()).problem,'tab_changed')
})
