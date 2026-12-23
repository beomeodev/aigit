import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import {spawn} from 'node:child_process'
import {PRESETS,webStore} from '../webguest.mjs'
import {createController,localApi} from '../telegram-bridge.mjs'

const sleep=ms=>new Promise(r=>setTimeout(r,ms))
test('Bird preset is a distinct low-privilege guest, with separate password and revocation',async()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'aigit-bird-'))
  try {
    const w=webStore(home)
    assert.deepEqual(PRESETS.bird,{name:'버드 (웹)',user:'bird'})
    w.add('bird');w.add('pickle')
    const b=w.newPass('bird'),p=w.newPass('pickle')
    assert.equal(await w.check(b.user,b.pass),'bird')
    assert.equal(await w.check(b.user,p.pass),null)
    assert.equal(await w.check(p.user,p.pass),'pickle')
    const bt=w.login('bird'),pt=w.login('pickle')
    assert.equal(w.who(bt).id,'bird');assert.equal(w.who(pt).id,'pickle')
    const newB=w.newPass('bird');assert.equal(w.who(bt),null)
    assert.equal(await w.check(b.user,b.pass),null)
    assert.equal(await w.check(newB.user,newB.pass),'bird')
    assert.equal(w.who(pt).id,'pickle')
    w.remove('bird')
    assert.equal(w.guests().length,1)
    assert.doesNotMatch(fs.readFileSync(path.join(home,'web.json'),'utf8'),new RegExp(b.pass))
  } finally {fs.rmSync(home,{recursive:true,force:true})}
})

test('CROWN mock Telegram → real AIGIT web guest → simulated Bird browser → CROWN; guest isolation and owner protection', {timeout:35000}, async()=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'aigit-bird-e2e-'))
  const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r))
  if(port>65515)throw Error('port range')
  const base='http://127.0.0.1:'+port+'/api/',guest='http://127.0.0.1:'+(port+20)
  fs.writeFileSync(path.join(home,'web.json'),JSON.stringify({on:true,url:guest+'/',guests:[]}),{mode:0o600})
  fs.writeFileSync(path.join(home,'config.json'),JSON.stringify({owner:'CROWN 시험',machines:[],autoUpdate:false,office:{enabled:false}}),{mode:0o600})
  const server=spawn(process.execPath,[path.resolve(import.meta.dirname,'../server.mjs')],{env:{...process.env,AGENTTALK_HOME:home,AGENTTALK_PORT:String(port),AGENTTALK_NO_AUTOUPDATE:'1',AGENTTALK_NO_OFFICE:'1',AGENTTALK_LOCAL_PEERS:'python'},stdio:'ignore'})
  try {
    let own
    for(let i=0;i<100;i++){try{const r=await fetch(base+'hello');if(r.ok){own=fs.readFileSync(path.join(home,'owner.token'),'utf8').trim();break}}catch{}await sleep(100)}
    assert.ok(own)
    const api=async(method,ep,body,token=own)=>{
      const res=await fetch(base+ep,{method,headers:{'x-agenttalk':token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})
      const j=await res.json();assert.ok(res.ok,JSON.stringify(j));return j
    }
    const bird=await api('POST','setup/web/guest',{id:'bird'}),pickle=await api('POST','setup/web/guest',{id:'pickle'})
    assert.equal(bird.user,'bird');assert.notEqual(bird.pass,pickle.pass)
    const other=await api('POST','rooms',{kind:'chat',title:'PRIVATE_PICKLE_ONLY',who:[{machine:'web',key:'web:pickle'}]})
    await api('POST','rooms/'+other.id+'/tell',{text:'PRIVATE_PICKLE_CONTENT'})
    const config={botId:101,userId:42,chatId:42,offset:1},state={botId:101,userId:42,offset:1,current:null,watch:{},peers:[]},out=[]
    const controller=createController({config,state,save(){},pace:async()=>{},api:localApi((url,opts)=>fetch(base+url.split('/api/')[1],opts),path.join(home,'owner.token')),bot:async(_,b)=>out.push(b.text)})
    const send=(id,text)=>controller.handle({update_id:id,message:{text,chat:{id:42,type:'private'},from:{id:42,is_bot:false}}})
    await send(1,'/agents');const i=state.peers.findIndex(p=>p.machine==='web'&&p.key==='web:bird')
    assert.ok(i>=0);await send(2,'/new '+(i+1)+' Bird 브리지 시험');assert.ok(state.current)
    const id=state.current
    await send(3,'@버드 (웹) BIRD-01: 다른 서비스에 접속하지 말고 BIRD_OK만 답해 주세요.')
    const signIn=async({user,pass})=>{
      const res=await fetch(guest+'/login',{method:'POST',body:new URLSearchParams({user,pass}),redirect:'manual'})
      assert.equal(res.status,303)
      assert.match(res.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/)
      return res.headers.get('set-cookie').split(';')[0]
    }
    assert.equal((await fetch(guest+'/',{redirect:'manual'})).status,303)
    const bc=await signIn(bird),pc=await signIn(pickle)
    const bh={cookie:bc},ph={cookie:pc}
    const list=await(await fetch(guest+'/',{headers:bh})).text()
    assert.match(list,/Bird 브리지 시험/);assert.doesNotMatch(list,/PRIVATE_PICKLE_ONLY/)
    assert.equal((await fetch(guest+'/r/'+other.id,{headers:bh})).status,404)
    assert.equal((await fetch(guest+'/r/'+id,{headers:ph})).status,404)
    assert.equal((await fetch(guest+'/api/rooms',{headers:bh})).status,404)
    const page=await(await fetch(guest+'/r/'+id,{headers:bh})).text()
    assert.match(page,/방 주인 · CROWN 시험/);assert.match(page,/BIRD-01/);assert.match(page,/직접 실행 대상 · 최신 방 주인 요청/)
    assert.doesNotMatch(page,/PRIVATE_PICKLE_CONTENT/)
    const req=page.match(/name="req" value="([a-f0-9]+)"/)?.[1];assert.ok(req)
    for(let j=0;j<2;j++) {
      const res=await fetch(guest+'/r/'+id+'/say',{method:'POST',headers:bh,body:new URLSearchParams({text:'BIRD_OK',req}),redirect:'manual'})
      assert.equal(res.status,303)
    }
    const view=await api('GET','rooms/'+id+'?peek=1')
    const replies=view.messages.filter(m=>m.text==='BIRD_OK')
    assert.equal(replies.length,1);assert.equal(replies[0].kind,'talk');assert.equal(replies[0].from,'버드 (웹)');assert.doesNotMatch(await(await fetch(guest+'/r/'+id,{headers:bh})).text(),/직접 실행 대상 · 최신 방 주인 요청/)
    await controller.relay();await controller.relay()
    assert.equal(out.filter(t=>t.includes('버드 (웹) #')&&t.endsWith('BIRD_OK')).length,1)
    assert.ok(!out.join('\n').includes('PRIVATE_PICKLE_CONTENT'))
    await api('POST','setup/web/pass',{id:'bird'})
    assert.equal((await fetch(guest+'/',{headers:bh,redirect:'manual'})).status,303)
    assert.equal((await fetch(guest+'/',{headers:ph})).status,200)
  }finally{const exit=new Promise(r=>server.once('exit',r));server.kill();await exit;fs.rmSync(home,{recursive:true,force:true})}
})
