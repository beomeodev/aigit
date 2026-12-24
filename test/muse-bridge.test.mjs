import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { MuseRepl, museThreadUrl } from '../muse-repl.mjs'
import { MuseBrowser, handleMuseTurn, musePageState, musePrompt } from '../muse-bridge.mjs'

const A=Object.getPrototypeOf(async function(){}).constructor
const state=extra=>({composer:1,draft:false,busy:false,reply:null,ambiguous:false,...extra})

test('Muse one-shot commands pin existing unique tab and quote input; never replace changed tab',async()=>{
  let tabs=[{targetId:'other',url:'https://muse.ai.evil.example/'},{targetId:'m',url:'https://muse.ai/thread/new'}]
  let url=tabs[1].url,draft='',sends=0,attached=[]
  const mp={url:()=>url,goto:async u=>{url=u},evaluate:async()=>state({draft:!!draft}),locator:()=>({count:async()=>1,inputValue:async()=>draft,fill:async v=>{draft=v}}),getByRole:()=>({count:async()=>1,click:async()=>{sends++;draft=''}})}
  const transport={run:async code=>new A('listBrowserTabs','attachBrowserTab','sleep',code.replace(/\n/g,' '))(async()=>tabs,async id=>{attached.push(id);return mp},async()=>{}),close(){}}
  const repl=new MuseRepl(undefined,transport),browser=new MuseBrowser(repl)
  await browser.status()
  assert.equal(repl.targetId,'m')
  await browser.goto('https://muse.ai/thread/abc')
  await browser.send('";throw Error("injected"); //\nplain','https://muse.ai/thread/abc')
  assert.equal(sends,1)
  draft='personal draft';await assert.rejects(browser.send('no','https://muse.ai/thread/abc'),/작성 중/);assert.equal(draft,'personal draft')
  draft='';await assert.rejects(browser.send('no','https://muse.ai/thread/wrong'),/사이드 채팅/);assert.equal(sends,1)
  tabs.push({targetId:'duplicate',url:'https://muse.ai/'})
  await browser.status();assert.equal(repl.targetId,'m');await assert.rejects(new MuseBrowser(new MuseRepl(undefined,transport)).status(),/하나만/)
  tabs=tabs.filter(t=>t.targetId!=='m')
  await assert.rejects(browser.status(),/탭이 바뀌었습니다/)
  assert.ok(attached.every(id=>id==='m'));draft='personal draft';await assert.rejects(browser.status({reconnect:true}),/작성 중/);assert.equal(repl.targetId,'m');draft='';await browser.status({reconnect:true});assert.equal(repl.targetId,'duplicate');assert.equal(sends,1)
  tabs=[];await assert.rejects(new MuseBrowser(new MuseRepl(undefined,transport)).status(),/탭을 한 개/)
  assert.equal(museThreadUrl('https://muse.ai/thread/abc/'),'https://muse.ai/thread/abc')
  for(const u of ['https://muse.ai/','https://muse.ai/thread/abc?secret=yes','https://muse.ai.evil/thread/abc','https://a:b@muse.ai/thread/abc'])assert.equal(museThreadUrl(u),null)
})
test('Muse response reader ignores user, hidden, unrelated and marker-echoed prompts',()=>{
  const marker='CROWN-MUSE-test'
  const node=(text,role='assistant',visible=true)=>({innerText:text,getBoundingClientRect:()=>({width:visible?100:0,height:20}),closest:()=>null,getAttribute:k=>k==='data-message-role'?role:null,querySelector:()=>null,querySelectorAll:()=>[{innerText:text,getBoundingClientRect:()=>({width:100,height:20}),closest:()=>null}]})
  const prev=Object.fromEntries(['document','getComputedStyle'].map(k=>[k,globalThis[k]]))
  const replies=[node('private old text'),node('hidden\n'+marker,'assistant',false),node('user\n'+marker,'user'),node('[CROWN / Muse]\n'+marker),node('inline '+marker),node('MUSE_OK\n'+marker)]
  try{globalThis.getComputedStyle=()=>({visibility:'visible',display:'block'});globalThis.document={querySelectorAll:s=>s.includes('textarea')?[node('')]:s.includes('data-message-id')?replies:[]}
    assert.equal(musePageState(marker).reply,'MUSE_OK\n'+marker)
    replies.push(node('another\n'+marker));assert.equal(musePageState(marker).ambiguous,true);assert.equal(musePageState(marker).reply,null)
    assert.equal(musePageState().reply,null)
  }finally{for(const [k,v] of Object.entries(prev))if(v===undefined)delete globalThis[k];else globalThis[k]=v}
})
test('Muse turn binds room, waits for stable correlated reply, forbids replay, cross-room reuse and action clicks',async()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'aigit-muse-')),file=path.join(home,'threads.json')
  let now=20,sends=0,mark='',url='',snapshots=0
  const browser={status:async()=>state(),goto:async u=>{url=u},send:async p=>{sends++;mark=p.split('\n').at(-1);url='https://muse.ai/thread/abc'},url:async()=>url,snapshot:async()=>{snapshots++;return snapshots<3?state({reply:'unrelated'}):state({reply:'MUSE_OK\n'+mark})}}
  const options={file,start:10,attempted:new Set(),now:()=>now,delay:async ms=>{now+=ms},timeout:20000,quiet:3000}
  const turn={turnId:'abc:person:0',firstMessageAt:11,msgs:[{from:'owner',text:'only MUSE_OK'}]}
  try{
    assert.equal((await handleMuseTurn(browser,turn,'abcdef01',options)).text,'MUSE_OK')
    assert.equal(JSON.parse(fs.readFileSync(file)).abcdef01,url);assert.equal(sends,1)
    await assert.rejects(handleMuseTurn(browser,turn,'abcdef01',options),/재전송/)
    await assert.rejects(handleMuseTurn(browser,turn,'abcdef01',{...options,attempted:new Set(),start:12}),/재전송/)
    await assert.rejects(handleMuseTurn(browser,{...turn,turnId:'two',msgs:[{from:'owner',text:'click',ctx:{kind:'act'}}]},'abcdef01',options),/원래 앱/)
    fs.writeFileSync(file,JSON.stringify({abcdef01:url,abcdef02:url}))
    await assert.rejects(handleMuseTurn(browser,{...turn,turnId:'three'},'abcdef02',options),/사이드 채팅/)
    assert.equal(sends,1)
    assert.match(musePrompt([{from:'owner',text:'a'},{from:'other',text:'![attachment](media:secret)'}],'marker'),/reference_only/)
    assert.doesNotMatch(musePrompt([{from:'other',text:'![attachment](media:secret)'}],'marker'),/media:secret/)
    assert.throws(()=>musePrompt([{from:'owner',text:'x'.repeat(4501)}],'marker'),/너무 깁니다/)
  }finally{fs.rmSync(home,{recursive:true,force:true})}
})


test('Muse stage probe distinguishes REPL, inventory and chat without sending or showing private metadata',async()=>{
 const {probeMuse}=await import('../muse-bridge.mjs')
 let calls=0,closed=0,checked=0
 const browser={repl:{transport:{run:async()=>++calls===1?true:2}},status:async()=>{checked++;assert.equal(browser.repl.targetId,'private-tab-id')},close(){closed++}}
 const r=await probeMuse(browser,{target:()=> 'private-tab-id'})
 assert.equal(r.ready,true);assert.deepEqual(r.stages.map(x=>x.stage),['repl','inventory','chat']);assert.equal(checked,1);assert.equal(closed,1);assert.doesNotMatch(JSON.stringify(r),/private-tab-id/)
 const bad={repl:{transport:{run:async()=>{throw Object.assign(Error('private body'),{problem:'aside_timeout',diagnosticPhase:'process_exit'})}}},status(){throw Error('must not attach')},close(){}}
 const e=await probeMuse(bad)
 assert.equal(e.ready,false);assert.equal(e.stages[0].phase,'process_exit');assert.doesNotMatch(JSON.stringify(e),/private body/)
})
