// Passive observations from the existing authenticated bridge's usage event.
import fs from 'node:fs'
import path from 'node:path'
const LABEL='일간'
const pct=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100
export function pickleWindow(event,now=Date.now()){
 if(event?.event!=='usage')return null
 const data=event.data,c=data?.kind==='credits'?data:data?.kind==='plan'?data.credits:null
 if(!c||c.period!=='day'||![c.allowance,c.used,c.remaining].every(n=>Number.isFinite(n)&&n>=0)||!c.allowance||typeof c.exhausted!=='boolean')return null
 // Do not guess the denominator when independently purchased/bonus credits change the accounting.
 if(Math.abs(c.used+c.remaining-c.allowance)>Math.max(1e-6,c.allowance*1e-9))return null
 const remaining=c.remaining/c.allowance*100
 if(!pct(remaining)||typeof c.reset_at!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(c.reset_at))return null
 const resetAt=Date.parse(c.reset_at)
 if(!Number.isSafeInteger(resetAt)||resetAt<=now||resetAt-now>26*3600000)return null
 return {label:LABEL,remaining,resetAt,observedAt:now,source:'pickle-event',denied:c.exhausted}
}
function valid(w,now){
 return w&&Object.keys(w).sort().join(',')==='denied,label,observedAt,remaining,resetAt,source'&&w.label===LABEL&&w.source==='pickle-event'&&pct(w.remaining)&&typeof w.denied==='boolean'&&Number.isSafeInteger(w.observedAt)&&w.observedAt>0&&w.observedAt<=now&&Number.isSafeInteger(w.resetAt)&&w.resetAt>w.observedAt&&w.resetAt-w.observedAt<=26*3600000
}
export function pickleObservation(home,now=Date.now){
 const file=path.join(home,'pickle-quota.json')
 const read=()=>{try{const w=JSON.parse(fs.readFileSync(file,'utf8'));return valid(w,now())?w:null}catch{return null}}
 return {
  accept(w){const at=now();if(!valid(w,at)||at-w.observedAt>60000)throw Error('invalid_pickle_quota');const old=read();if(old&&old.observedAt>=w.observedAt)return false;fs.writeFileSync(file+'.tmp',JSON.stringify(w),{mode:0o600});fs.renameSync(file+'.tmp',file);return true},
  merge(agents){const w=read();if(!w)return agents;return agents.map(a=>a.id!=='pickle'?a:{...a,quota:{windows:[{...w,fresh:now()-w.observedAt<30*60000&&w.resetAt>now()}]}})}
 }
}

// Consume only authenticated usage events, never request a chat turn. On a
// timeout after observing an event, retain the count; no initial snapshot assumed.
export async function collectPickleQuota(client,{signal,once=false,publish,now=Date.now}={}){
 let count=0
 try{for await(const event of client.events({signal})){
  if(signal?.aborted)break
  const w=pickleWindow(event,now());if(!w)continue
  await publish(w);count++;if(once)break
 }}catch(e){if(!signal?.aborted)throw e}
 return count
}
