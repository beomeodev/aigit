// F40: conservative local recovery. No browser kill, tab mutation, or model submission.
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
const TRANSPORT=new Set(['aside','aside_profile','aside_timeout','aside_window'])
const STATES=new Set(['waiting','healthy','grace','manual','launch_requested','launch_failed','recovered','paused','unsupported','cooldown'])
const HOUR=3600000, GRACE=60000, FRESH=60000, COOLDOWN=900000
export function readRecovery(file){
 try{const raw=JSON.parse(fs.readFileSync(file,'utf8'));if(!Array.isArray(raw)||raw.some(e=>!Number.isSafeInteger(e?.at)||!STATES.has(e.state)))return null;return raw.map(({at,state})=>({at,state})).slice(-400)}catch(e){return e.code==='ENOENT'?[]:null}
}
export function inspectAside(){
 const out=execFileSync('/bin/launchctl',['list'],{encoding:'utf8',timeout:4000,maxBuffer:2*1024*1024})
 if(!/^PID\s+Status\s+Label/m.test(out))throw Error('inspect_failed')
 const labels=out.split('\n').map(line=>line.trim().split(/\s+/)).filter(([pid])=>/^\d+$/.test(pid)).map(x=>x[2]||'')
 return labels.some(label=>label.startsWith('application.at.studio.AsideBrowser.'))
}
export function asideWatchdog({observe,file,now=Date.now,supported=process.platform==='darwin',inspect=inspectAside,allowRunning=()=>false,launch=()=>execFileSync('/usr/bin/open',['-a','Aside'],{timeout:8000,stdio:'ignore'})}){
 const history=readRecovery(file),historyOK=history!==null
 let events=history||[],state='waiting',since=null,absent=0,incident=false
 const record=(next,force=false)=>{
  if(state===next&&!force)return
  const items=[...events,{at:now(),state:next}].slice(-400)
  // Persist the action reservation before launching. A disk failure prohibits action.
  fs.writeFileSync(file+'.tmp',JSON.stringify(items),{mode:0o600});fs.renameSync(file+'.tmp',file)
  events=items;state=next
 }
 const reset=()=>{since=null;absent=0}
 const fresh=(b,t)=>b&&b.busy===false&&Number.isSafeInteger(b.seen)&&t-b.seen>=0&&t-b.seen<35000&&Number.isSafeInteger(b.checkedAt)&&t-b.checkedAt>=0&&t-b.checkedAt<FRESH
 function tick(){
  if(!supported){state='unsupported';return}
  if(!historyOK){state='manual';return}
  const t=now(),{bridges,active}=observe()
  if(active||!Array.isArray(bridges)||bridges.length!==2||!bridges.every(b=>fresh(b,t))){reset();record('paused');return}
  if(bridges.every(b=>b.ready===true)){reset();record(incident?'recovered':'healthy');incident=false;return}
  if(!bridges.every(b=>b.ready===false&&TRANSPORT.has(b.problem))){
   reset();record(bridges.some(b=>b.ready===false&&TRANSPORT.has(b.problem))?'manual':'waiting');return
  }
  incident=true
  since??=t
  if(t-since<GRACE){record('grace');return}
  let running
  try{running=inspect()}catch{absent=0;record('manual');return}
  if(running!==false&&!(running===true&&allowRunning())){absent=0;record('manual');return}
  if(++absent<2)return
  const attempts=events.filter(e=>e.state==='launch_requested'&&t-e.at<HOUR)
  if(attempts.length>=2||attempts.some(e=>t-e.at<COOLDOWN)){record('cooldown');return}
  // Two observations; opt-in managed mode may activate an existing app without killing it.
  record('launch_requested',true)
  reset()
  try{launch()}catch{record('launch_failed')}
 }
 return {tick,snapshot:()=>({state,since,events:events.slice(-40)})}
}
