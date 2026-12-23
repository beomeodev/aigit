// Local-only ingestion. Browser messages are data, never commands or turn replies.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
export const digest=v=>createHash('sha256').update(String(v)).digest('hex')
const hex=/^[a-f0-9]{64}$/, id=/^[a-f0-9]{8}$/, pid=/^[a-f0-9]{6}$/
export const providers=new Set(['gemini-agent','muse','dots','bird','codex','antigravity'])
export function reportProvider(p){
 const h=p?.harness
 if(['gemini-agent','muse'].includes(p?.machine)&&h===p.machine)return h
 if(p?.machine==='toolrun'&&['codex','antigravity'].includes(h))return h
 if(p?.machine==='dots'&&h==='dots')return h
 if(p?.machine==='tool'&&['dots','bird','codex','antigravity'].includes(h))return h
 return null
}
export function explicitReport(text){
 const m=typeof text==='string'&&text.match(/^CROWN_REPORT ([A-Za-z0-9_.:-]{8,128})\r?\n([\s\S]+)$/)
 return m&&m[2].trim()?{sourceId:m[1],text:m[2].trim()}:null
}
function privateSeat(r,p){return r.kind==='chat'&&r.ready!==false&&!r.archived&&!r.crownControllerId&&!r.crownWorkflowId&&r.via!=='plugin'&&r.status!=='done'&&r.people.length===1&&r.people[0]===p&&['joined','invited'].includes(p.state)}
export function appendAgentReport(r,p,{provider,eventKey,text},post){
 if(!privateSeat(r,p)||!providers.has(provider)||reportProvider(p)!==provider||!hex.test(eventKey||'')||typeof text!=='string'||!text.trim()||text!==text.trim()||text.length>5800)throw Error('invalid_report_target')
 const old=r.messages.find(m=>m.agentReport?.eventKey===eventKey)
 if(old){if(old.by!==p.id||old.text!==text||old.agentReport.provider!==provider)throw Error('report_id_conflict');return {ok:true,duplicate:true,messageN:old.n}}
 post(r,p.name,text,'talk',p.id)
 const m=r.messages.at(-1);m.agentReport={version:1,provider,eventKey};return {ok:true,duplicate:false,messageN:m.n}
}
export function collectAgentReports(rooms,offset=0,limit=100){
 if(!Number.isSafeInteger(offset)||offset<0||offset>1000000||!Number.isSafeInteger(limit)||limit<1||limit>200)throw Error('invalid_report_page')
 const entries=[]
 for(const r of rooms){
  if(!id.test(r.id||'')||r.kind!=='chat'||r.people.length!==1)continue
  const p=r.people[0],provider=reportProvider(p)
  if(!provider||!pid.test(p.id||''))continue
  for(const m of r.messages||[]){const a=m.agentReport;if(a?.version!==1||a.provider!==provider||!hex.test(a.eventKey||'')||m.kind!=='talk'||m.by!==p.id||typeof m.text!=='string'||!m.text.trim()||m.text.length>5800||!Number.isSafeInteger(m.n)||!Number.isSafeInteger(m.at))continue;entries.push({roomId:r.id,messageN:m.n,provider,eventKey:a.eventKey,text:m.text,receivedAt:m.at})}
 }
 entries.sort((a,b)=>a.receivedAt-b.receivedAt||a.roomId.localeCompare(b.roomId)||a.messageN-b.messageN)
 return {entries:entries.slice(offset,offset+limit),total:entries.length,offset}
}
// Durable checkpoint stores only hashes of native IDs, not conversation text.
// First observation establishes a baseline. If the visible history loses every anchor,
// stop rather than silently importing old conversations from a different tab/thread.
export function reportCapture(home,provider,scope,{now=Date.now,quiet=4000}={}){
 const key=digest(provider+'\0'+scope),file=path.join(home,'agent-report-'+key+'.json')
 const read=()=>{try{const x=JSON.parse(fs.readFileSync(file,'utf8'));if(x.version!==1||!Array.isArray(x.seen)||!x.seen.every(x=>hex.test(x)))throw Error();return x}catch(e){if(e.code==='ENOENT')return null;throw Error('report_checkpoint_invalid')}}
 const write=x=>{fs.mkdirSync(home,{recursive:true,mode:0o700});fs.writeFileSync(file+'.tmp',JSON.stringify(x),{mode:0o600});fs.renameSync(file+'.tmp',file);fs.chmodSync(file,0o600)}
 let state=read(),pending=new Map()
 const clean=t=>!/(?:AIGIT-REPLY-|CROWN-MUSE-)[a-f0-9]+|\[AIGIT \/ Gemini Agent\]|\[CROWN \/ Muse\]/i.test(t)
 const remember=(k)=>{state.seen=[...state.seen.filter(x=>x!==k),k].slice(-256);write(state)}
 return {
  hold(){if(!state||state.hold)return false;state.hold=true;write(state);return true},
  release(){if(state){state.hold=false;write(state)}},
  async scan(rows,deliver){
   if(!Array.isArray(rows)||rows.length>500||rows.some(x=>!x||typeof x.id!=='string'||!x.id||x.id.length>300||typeof x.text!=='string'||x.text.length>60000)||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error('report_snapshot_invalid')
   if(!rows.length)return {state:'waiting',added:0}
   const items=rows.map(r=>({...r,k:digest(r.id)}))
   if(!state){state={version:1,seen:items.map(x=>x.k).slice(-256),hold:false};write(state);return {state:'baseline',added:0}}
   const latest=items.findLastIndex(r=>state.seen.includes(r.k))
   if(latest<0)throw Error('report_capture_gap')
   let added=0
   for(const k of pending.keys())if(!items.some(x=>x.k===k))pending.delete(k)
   for(const x of items.slice(latest+1)){
    if(state.seen.includes(x.k))continue
    const t=x.text.trim()
    if(!t)break
    if(!clean(t)){remember(x.k);pending.delete(x.k);continue}
    // A turn with an uncertain markerless response must be reviewed manually.
    if(state.hold)throw Error('report_capture_held')
    const h=digest(t),prev=pending.get(x.k)
    if(!prev||prev.hash!==h){pending.set(x.k,{hash:h,at:now()});break}
    if(now()-prev.at<quiet)break
    const parts=[];let left=t;while(left.length){let end=Math.min(5650,left.length);if(end<left.length&&/[\uD800-\uDBFF]/.test(left[end-1]))end--;parts.push(left.slice(0,end));left=left.slice(end)}
    for(let i=0;i<parts.length;i++)await deliver({provider,eventKey:digest(key+'\0'+x.k+'\0'+i),text:(parts.length>1?'['+(i+1)+'/'+parts.length+']\n':'')+parts[i].trim()})
    remember(x.k);pending.delete(x.k);added++
   }
   return {state:'ready',added}
  }
 }
}
