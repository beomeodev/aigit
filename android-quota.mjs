// Read the owner's ordinary Android usage UI. No private API, credentials, model
// calls, screenshot upload, device unlocking, notification reading or purchases.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {pathToFileURL} from 'node:url'
import {HOME} from './settings.mjs'
const exec=promisify(execFile)
const specs={bird:{package:'com.naver.nep',header:/^사용량[·ㆍ・\s]*저장\s*공간$/,anchor:'오늘 사용량',reset:/매일\s*(?:오전|새벽)\s*4시(?:에)?\s*초기화/,nav:/^(?:사용량[·ㆍ・\s]*저장\s*공간|사용량)$/},pickle:{package:'com.pickle.client',header:/^나의 피클$/,anchor:'일일 사용량 한도',reset:/매일\s*(?:오전|새벽)\s*4시(?:에)?\s*(?:한도가\s*)?초기화/,nav:/^나의 피클$/}}
const pct=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100
const normalize=s=>s.replace(/\s+/g,' ').trim()
const decode=s=>s.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g,x=>{const named={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"};if(Object.hasOwn(named,x))return named[x];const n=x.startsWith('&#x')?parseInt(x.slice(3,-1),16):Number(x.slice(2,-1));return n>=0&&n<=0x10ffff?String.fromCodePoint(n):''})
function nodes(xml,provider){
 const spec=specs[provider]
 if(!spec||typeof xml!=='string'||xml.length>2_000_000||!xml.includes('<hierarchy')||!xml.includes('</hierarchy>')||/<!DOCTYPE|<!ENTITY/i.test(xml))return null
 const rows=[],stack=[]
 for(const hit of xml.matchAll(/<node\b[^>]*>|<\/node>/g)){
  if(hit[0]==='</node>'){stack.pop();continue}
  const a=Object.fromEntries([...hit[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],decode(m[2])]))
  const labels=[...new Set([a.text,a['content-desc']].filter(Boolean).map(normalize).filter(Boolean))]
  const bounds=(a.bounds||'').match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/)?.slice(1).map(Number)
  let row=null
  if(a.package===spec.package&&bounds&&bounds[2]>bounds[0]&&bounds[3]>bounds[1]){
   row={labels,bounds,clickable:a.clickable==='true',enabled:a.enabled==='true',parent:stack.at(-1)||null}
   rows.push(row)
  }
  if(!hit[0].endsWith('/>'))stack.push(row)
 }
 return rows.length?rows:null
}
export function nextDailyReset(at){const day=86400000,offset=5*3600000;return (Math.floor((at+offset)/day)+1)*day-offset}
export function parseAndroidQuota(provider,xml,at=Date.now()){
 const spec=specs[provider],rows=nodes(xml,provider)
 if(!rows)return null
 const lines=rows.flatMap(r=>r.labels)
 const headers=lines.filter(v=>spec.header.test(v)),anchors=lines.map((v,i)=>v===spec.anchor?i:-1).filter(i=>i>=0)
 if(headers.length!==1||anchors.length!==1)return null
 const start=anchors[0],end=lines.findIndex((v,i)=>i>start&&spec.reset.test(v))
 if(end<0||end-start>8)return null
 const region=lines.slice(start+1,end+1)
 const matches=region.flatMap(v=>[...v.matchAll(provider==='bird'?/^(\d{1,3}(?:\.\d+)?)\s*%$|^(\d{1,3}(?:\.\d+)?)\s*%\s*사용(?:함|됨)?$/g:/^(\d{1,3}(?:\.\d+)?)\s*%\s*사용(?:함|됨)?$/g)].map(m=>Number(m[1]??m[2])))
 if(matches.length!==1||!pct(matches[0]))return null
 const resetAt=nextDailyReset(at),remaining=Math.round((100-matches[0])*100)/100
 return {label:'일간',remaining,resetAt,observedAt:at,source:provider+'-android',denied:remaining===0}
}
function navTarget(provider,xml){
 const rows=nodes(xml,provider)
 if(!rows)return null
 const hits=new Map()
 for(const r of rows.filter(r=>r.enabled&&r.labels.some(v=>specs[provider].nav.test(v)))){
  let target=r
  while(target&&!target.clickable)target=target.parent
  if(!target?.enabled)continue
  // A standard Android list item often has a non-clickable text child.
  // Tap the exact visible label's center, not an arbitrary ancestor center.
  const [x,y,x2,y2]=r.bounds,[tx,ty,tx2,ty2]=target.bounds
  if(x<tx||y<ty||x2>tx2||y2>ty2)continue
  const prev=hits.get(target)
  if(!prev||(x2-x)*(y2-y)<(prev[2]-prev[0])*(prev[3]-prev[1]))hits.set(target,r.bounds)
 }
 if(hits.size!==1)return null
 const [x,y,x2,y2]=hits.values().next().value
 return [Math.floor((x+x2)/2),Math.floor((y+y2)/2)]
}
function valid(provider,w,at){return w&&Object.keys(w).sort().join(',')==='denied,label,observedAt,remaining,resetAt,source'&&w.label==='일간'&&w.source===provider+'-android'&&pct(w.remaining)&&w.denied===(w.remaining===0)&&Number.isSafeInteger(w.observedAt)&&w.observedAt>0&&w.observedAt<=at&&w.resetAt===nextDailyReset(w.observedAt)}
const file=(home,id)=>path.join(home,'android-quota-'+id+'.json')
export function androidObservation(home,now=Date.now){
 return {accept(id,w){if(!Object.hasOwn(specs,id)||!valid(id,w,now())||now()-w.observedAt>60000)throw Error('invalid_android_quota')
   fs.mkdirSync(home,{recursive:true,mode:0o700});const f=file(home,id),tmp=f+'.'+randomUUID()
   try{const prior=JSON.parse(fs.readFileSync(f,'utf8'));if(valid(id,prior,now())&&prior.observedAt>=w.observedAt)return false}catch{}
   try{fs.writeFileSync(tmp,JSON.stringify(w),{mode:0o600,flag:'wx'});fs.renameSync(tmp,f)}finally{try{fs.unlinkSync(tmp)}catch{}}
   return true
  },merge(agents){const at=now();return agents.map(a=>{if(!Object.hasOwn(specs,a.id))return a
   try{const w=JSON.parse(fs.readFileSync(file(home,a.id),'utf8'));if(!valid(a.id,w,at))return a
    const prior=(a.quota?.windows||[]).find(v=>v.source==='pickle-event'&&v.label==='일간')
    // A fresh exact event is preferable to a rounded app percentage unless the app
    // was read later. Never replace a newer event with an older UI reading.
    if(prior?.observedAt>=w.observedAt)return a
    return {...a,quota:{windows:[{...w,fresh:at-w.observedAt<30*60000&&w.resetAt>at}]}}
   }catch{return a}
  })}}
}
// Only the foreground, explicitly authorized USB device. Avoid TCP/wireless
// serials and never adb connect, adb root, unlock, install or start apps.
export function adbTransport(serial,{run=exec}={}){
 if(typeof serial!=='string'||!/^[A-Za-z0-9_.-]{1,120}$/.test(serial))throw Error('usb_serial_required')
 const adb=async args=>(await run('adb',['-s',serial,...args],{encoding:'utf8',timeout:15000,maxBuffer:2_100_000})).stdout
 const foreground=async provider=>{
  const devices=(await run('adb',['devices','-l'],{encoding:'utf8',timeout:5000,maxBuffer:100000})).stdout.split(/\r?\n/)
  if(!devices.some(line=>line.split(/\s+/)[0]===serial&&line.split(/\s+/)[1]==='device'&&/\busb:/.test(line)))throw Error('authorized_usb_required')
  const activity=await adb(['shell','dumpsys','activity','activities'])
  const resumed=activity.split(/\r?\n/).filter(l=>/\b(?:mResumedActivity|topResumedActivity)\b/.test(l))
  if(!resumed.length||!resumed.every(l=>l.includes(specs[provider].package+'/')))throw Error('app_not_foreground')
 }
 return {async dump(provider){
  await foreground(provider)
  const remote='/data/local/tmp/crown-quota-'+randomUUID()+'.xml'
  try{await adb(['shell','uiautomator','dump',remote]);const xml=await adb(['exec-out','cat',remote]);await foreground(provider);return xml}
  finally{try{await adb(['shell','rm','-f',remote])}catch{}}
 },async back(provider){await foreground(provider);await adb(['shell','input','keyevent','KEYCODE_BACK'])},async tap(provider,x,y){await foreground(provider);await adb(['shell','input','tap',String(x),String(y)])}}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
export async function collectAndroid({provider,transport,refresh=false,now=Date.now,wait=sleep}){
 if(!Object.hasOwn(specs,provider))throw Error('provider_unsupported')
 let xml=await transport.dump(provider)
 if(!parseAndroidQuota(provider,xml,now()))throw Error('usage_screen_unverified')
 if(refresh){
  // Explicit dedicated-device mode only. Back out of an identified usage screen
  // and re-enter the unique clickable usage item, never click coupon/reset buttons.
  await transport.back(provider);await wait(1200)
  xml=await transport.dump(provider);const target=navTarget(provider,xml)
  if(!target||parseAndroidQuota(provider,xml,now()))throw Error('usage_navigation_unverified')
  await transport.tap(provider,...target);await wait(1800);xml=await transport.dump(provider)
 }
 const w=parseAndroidQuota(provider,xml,now());if(!w)throw Error('usage_screen_unverified')
 return w
}
async function main(){
 const [cmd,provider,serial,mode]=process.argv.slice(2)
 if(!['once','run'].includes(cmd)||!Object.hasOwn(specs,provider)||cmd==='run'&&mode!=='--dedicated'||cmd==='once'&&mode!==undefined)throw Error('usage: node android-quota.mjs once|run bird|pickle USB_SERIAL [--dedicated]')
 const transport=adbTransport(serial),q=androidObservation(HOME)
 fs.mkdirSync(HOME,{recursive:true,mode:0o700});const lock=path.join(HOME,'android-quota-'+createHash('sha256').update(serial).digest('hex').slice(0,24)+'.pid')
 try{fs.writeFileSync(lock,String(process.pid),{mode:0o600,flag:'wx'})}catch{throw Error('device_collector_locked')}
 const release=()=>{try{if(fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock)}catch{}}
 process.on('exit',release);for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>process.exit(0))
 try{
  do{
   try{const w=await collectAndroid({provider,transport,refresh:cmd==='run'});q.accept(provider,w);console.log(JSON.stringify({provider,...w}))}
   catch(e){console.error('Android quota: '+(['app_not_foreground','authorized_usb_required','usage_navigation_unverified','usage_screen_unverified'].includes(e.message)?e.message:'collection_failed'));if(cmd==='once')process.exitCode=1}
   if(cmd==='run')await sleep(15*60000)
  }while(cmd==='run')
 }finally{release()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(()=>{console.error('Android quota: configuration/device unavailable');process.exitCode=1})
