// Dedicated owner-only native 1:1. Queue is written only by the Inbox service.
import fs from 'node:fs'
import path from 'node:path'
import {scopedPrompt} from './owner-execution.mjs'
export const INBOX_MACHINE='pickle-inbox', INBOX_NAME='피클', INBOX_HARNESS='pickle'
export const ECHO_ID='43b1eb8d-8f42-4e67-9a83-14c62ae9d176'
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
export const isInboxRoom=r=>r?.pickleInbox===true&&r.kind==='chat'&&r.people?.length===1&&r.people[0].machine===INBOX_MACHINE&&r.people[0].harness===INBOX_HARNESS&&!r.pickleSlack&&!r.plugins&&r.via!=='plugin'&&!r.crownControllerId&&!r.crownWorkflowId
export function ownerClient(home,fetcher=fetch){
 return async(action,body={})=>{
  const f=path.join(home,'pickle-inbox','credentials.json'),st=fs.lstatSync(f)
  if(!st.isFile()||st.mode&0o077||st.size>4096)throw Error('credential_unavailable')
  const key=JSON.parse(fs.readFileSync(f,'utf8')).owner
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('credential_unavailable')
  const r=await fetcher('http://127.0.0.1:48633/'+action,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(4000)})
  if(!r.ok)throw Object.assign(Error('inbox_unconfirmed'),{status:r.status})
  return r.json()
 }
}
export function inboxPrompt(text,execute=true){
 const p=scopedPrompt({msgs:[{from:'owner',ownerExecution:execute,text}]},6500)
 if(p.length>8000||Buffer.byteLength(JSON.stringify(p))>18000)throw Error('피클 Inbox 요청이 너무 깁니다.')
 return p
}
export function inboxRoomBridge({rooms,R,save,bump,call,enabled,now=Date.now,onReply=()=>{}}){
 let running=false,ready=false,healthyAt=0,lastSignalAt=null,blocked=false
 const valid=r=>isInboxRoom(r)&&r.ready&&!r.archived&&r.status==='talking'&&r.people[0].state==='joined'
 const current=()=>[...rooms.values()].filter(r=>r.pickleInbox===true)
 const status=()=>({ready:enabled()&&ready&&now()-healthyAt<20000,blocked,lastSignalAt})
 function target(r){return valid(r)&&current().length===1&&status().ready&&!blocked?r.people[0].id:null}
 function session(){return current().length===1&&valid(current()[0])?[{name:INBOX_NAME,key:'pickle-inbox:personal',machine:INBOX_MACHINE,harness:INBOX_HARNESS,mux:INBOX_MACHINE,status:status().ready&&!blocked?'idle':'resting'}]:[]}
 async function tick(){
  if(running||!enabled())return
  running=true
  try{
   const s=await call('status')
   if(!Array.isArray(s.jobs))throw Error('invalid_status')
   healthyAt=now();lastSignalAt=Math.max(s.lastCheckAt||0,s.lastPoll||0)||null
   ready=lastSignalAt!==null&&now()-lastSignalAt<12*60e3
   blocked=s.jobs.some(j=>['pending','claimed','uncertain'].includes(j.state))
   let rs=current()
   if(!rs.length&&ready&&!blocked){
    const proof=await call('result',{id:ECHO_ID})
    if(proof.state==='answered'&&proof.answer==='F62-PICKLE-E2E-OK'){
     const r=R.newChat({who:[{name:INBOX_NAME,machine:INBOX_MACHINE,harness:INBOX_HARNESS,mux:INBOX_MACHINE}]})
     r.pickleInbox=true;r.title=INBOX_NAME;r.plugins=false;r.ready=true;r.people[0].state='joined'
     rooms.set(r.id,r);try{save(r)}catch(e){rooms.delete(r.id);throw e}bump(r);rs=[r]
    }
   }
   if(rs.length!==1||!valid(rs[0]))return
   const r=rs[0],p=r.people[0],m=r.messages.findLast(x=>x.kind==='owner')
   if(!m||!UUID.test(m.crownDirectId||'')||m.crownDirectTarget!==p.id||!['registered','awaiting_reply'].includes(m.crownDirectOutcome?.state)||!r.active?.[p.id])return
   const id=m.crownDirectId
   // Persist intent before any enqueue. Never enqueue again after uncertainty,
   // including restart or a lost HTTP response. Reconcile by exact ID only.
   if(!m.pickleInboxDispatch){
    if(!ready||blocked)return
    const text=inboxPrompt(m.text,R.ownerExecutionAllowed(r,p,m))
    m.pickleInboxDispatch=true;try{save(r)}catch(e){delete m.pickleInboxDispatch;throw e}
    await call('enqueue',{id,text,ttlMinutes:30})
    blocked=true
    return
   }
   const j=await call('result',{id})
   if(j.id!==id)throw Error('receipt_mismatch')
   // Recheck room identity/state after asynchronous local IO.
   if(rooms.get(r.id)!==r||!valid(r)||r.messages.findLast(x=>x.kind==='owner')!==m||!r.active?.[p.id])return
   if(j.state==='claimed'&&m.crownDirectOutcome.state!=='awaiting_reply'){
    p.given=m.n;m.crownDirectOutcome={state:'awaiting_reply'};save(r);bump(r)
   }else if(j.state==='answered'&&typeof j.answer==='string'&&j.answer.trim()&&j.answer.length<=5800){
    p.given=m.n;R.chatSay(r,p,j.answer)
    m.crownDirectOutcome={state:'answered',replyN:r.messages.at(-1).n};onReply(r,p);save(r);bump(r)
   }else if(['expired','cancelled','abandoned','uncertain'].includes(j.state)){
    p.given=m.n;R.chatPass(r,p);m.crownDirectOutcome={state:'uncertain'};save(r);bump(r)
   }
  }catch{ready=false}finally{running=false}
 }
 return {tick,target,status,session}
}
