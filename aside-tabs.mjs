// Managed tabs are opt-in, local u0 only. Never close tabs, change auth, or send prompts.
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {HOME,settings} from './settings.mjs'
import {readAgentConfig,validateAgentUrl} from './gemini-agent-config.mjs'
import {quotaBinding,refreshQuotaBinding} from './browser-quota.mjs'

const IDS=['gemini-agent','muse'], validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x)
const file=(home,id)=>path.join(home,'aside-managed-'+id+'.json')
const origin=id=>id==='muse'?'https://muse.ai':'https://gemini.google.com'
const quotaURL=id=>origin(id)+(id==='muse'?'/':'/usage')
const chatURL=(id,home)=>id==='muse'?'https://muse.ai/':readAgentConfig(home)?.url
const safeURL=(id,raw)=>{try{const u=new URL(raw);return u.origin===origin(id)&&!u.username&&!u.password?u:null}catch{return null}}
const validChat=(id,url,home)=>{
 if(id==='gemini-agent'){try{return validateAgentUrl(url)===chatURL(id,home)}catch{return false}}
 const u=safeURL(id,url);return !!u&&!u.search&&!u.hash&&(u.pathname==='/'||/^\/thread\/[A-Za-z0-9_-]+\/?$/.test(u.pathname))
}
const validQuota=(id,url)=>{const u=safeURL(id,url);return !!u&&!u.search&&!u.hash&&u.origin+u.pathname===quotaURL(id)}
const allowed=()=>process.platform==='darwin'&&(settings().asideBrowser?.account??'u0')==='u0'
function read(home,id){
 try{
  const s=JSON.parse(fs.readFileSync(file(home,id),'utf8'))
  if(s.version!==1||s.account!=='u0'||!validId(s.chat)||!validId(s.quota)||s.chat===s.quota||(s.tag!==undefined&&!/^[a-f0-9-]{36}$/.test(s.tag))||!Array.isArray(s.opens)||s.opens.some(x=>!Number.isSafeInteger(x)||x<0))throw Error()
  return s
 }catch(e){if(e.code==='ENOENT')return null;throw Error('managed_config')}
}
function write(home,id,s){
 fs.mkdirSync(home,{recursive:true,mode:0o700})
 const f=file(home,id);fs.writeFileSync(f+'.tmp',JSON.stringify(s),{mode:0o600});fs.renameSync(f+'.tmp',f)
}
// Read-only diagnostic: use the saved chat binding, without opening or tagging tabs.
export function managedChatTarget(id,home=HOME){
 if(!IDS.includes(id))throw Error('managed_config')
 return read(home,id)?.chat??null
}
export function managedAsideEnabled(home=HOME){
 if(!allowed())return false
 try{return IDS.every(id=>!!read(home,id))}catch{return false}
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function list(repl,id){
 const rows=await repl.run(`return (await listBrowserTabs()).filter(t=>{try{return new URL(t.url).origin===${JSON.stringify(origin(id))}}catch{return false}}).map(t=>({targetId:t.targetId,url:t.url}))`)
 if(!Array.isArray(rows)||rows.some(t=>!validId(t?.targetId)||!safeURL(id,t.url))||new Set(rows.map(t=>t.targetId)).size!==rows.length)throw Error('tab_inventory')
 return rows
}
// sessionStorage is scoped to the tab. A restored tab can retain the opaque
// role tag even when its browser target ID changes. Duplicate tags remain ambiguous.
async function tagTab(repl,id,target,tag,role,expected){
 const key='crown-managed-tab-v1'
 return repl.run(`const a=${JSON.stringify({id,target,tag,role,expected,key})};const ts=await listBrowserTabs();const t=ts.filter(t=>t.targetId===a.target&&t.url===a.expected);if(t.length!==1)return false;const tab=await attachBrowserTab(a.target);if(tab.url()!==a.expected)return false;return await tab.evaluate(({key,value})=>{try{sessionStorage.setItem(key,value);return sessionStorage.getItem(key)===value}catch{return false}},{key:a.key,value:a.tag+':'+a.role});`)
}
async function taggedTabs(repl,id,tabs,tag,role){
 if(!tag||!tabs.length)return []
 const matches=await repl.run(`const a=${JSON.stringify({tabs,tag,role})};const ts=await listBrowserTabs();const found=[];for(const t of a.tabs){if(!ts.some(x=>x.targetId===t.targetId&&x.url===t.url))continue;const tab=await attachBrowserTab(t.targetId);if(tab.url()!==t.url)continue;const yes=await tab.evaluate(v=>{try{return sessionStorage.getItem('crown-managed-tab-v1')===v}catch{return false}},a.tag+':'+a.role);if(yes)found.push(t.targetId)}return found;`)
 if(!Array.isArray(matches)||matches.some(x=>!tabs.some(t=>t.targetId===x)))throw Error('tab_inventory')
 return tabs.filter(t=>matches.includes(t.targetId))
}
export async function seedManagedTabs(id,chat,quota,{home=HOME,repl,supported=allowed()}={}){
 if(!supported||!IDS.includes(id)||!validId(chat)||!validId(quota)||chat===quota)throw Error('managed_config')
 const tabs=await list(repl,id),c=tabs.find(t=>t.targetId===chat),q=tabs.find(t=>t.targetId===quota)
 if(!c||!q||!validChat(id,c.url,home)||!validQuota(id,q.url)||quotaBinding(id,home)?.targetId===chat)throw Error('managed_config')
 const previous=read(home,id),tag=previous?.tag||randomUUID()
 await tagTab(repl,id,chat,tag,'chat',c.url);await tagTab(repl,id,quota,tag,'quota',q.url)
 write(home,id,{version:1,account:'u0',chat,quota,tag,opens:previous?.opens||[]})
}
// A sole restored root can serve as chat only with positive idle screen
// evidence, no settings dialog, no draft and no other Muse tab. No raw text
// is returned. A tagged quota tab is never eligible for this fallback.
export async function cleanMuseRoot(repl,target){
 return repl.run(`const target=${JSON.stringify(target)};const ts=await listBrowserTabs();const picks=ts.filter(t=>t.targetId===target&&t.url==='https://muse.ai/');if(picks.length!==1)return false;const tab=await attachBrowserTab(target);if(tab.url()!=='https://muse.ai/')return false;return await tab.evaluate(()=>{const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[aria-hidden="true"]')};const q=[...document.querySelectorAll('textarea[placeholder="메시지 보내기"]')].filter(e=>visible(e)&&!e.disabled&&!e.readOnly);return q.length===1&&!String(q[0].value||'').trim()&&![...document.querySelectorAll('dialog,[role="dialog"],[data-message-item][aria-busy="true"],[data-message-item] [aria-busy="true"]')].some(visible)});`)
}
// Role identity is durable. Unknown Muse tabs at the same URL must never be guessed.
// Known tabs that navigated unexpectedly are not repurposed.
export function managedTabRepair(id,repl,{home=HOME,now=Date.now,supported=allowed(),open=url=>execFileSync('/usr/bin/open',['-a','Aside',url],{timeout:8000,stdio:'ignore'}),delay=sleep,bind=refreshQuotaBinding,isCleanMuse=cleanMuseRoot,chatOnlyOnQuotaFailure=false}={}){
 let last=-Infinity,inflight=false,lastResult=null;const taggedOnce=new Set()
 return async({force=false}={})=>{
  if(!supported)return {enabled:false}
  let s
  try{s=read(home,id)}catch{return {enabled:true,problem:'tab_changed'}}
  if(!s)return {enabled:false}
  if(inflight||(!force&&now()-last<60000))return lastResult?{...lastResult,quotaUpdated:false,skipped:true}:{enabled:true,problem:'checking'}
  let role='chat',chatVerified=false
  const fail=problem=>{
   return lastResult=chatOnlyOnQuotaFailure&&role==='quota'&&chatVerified
    ?{enabled:true,chat:s.chat,quotaPending:true,quotaProblem:problem}
    :{enabled:true,problem}
  }
  last=now();inflight=true;lastResult=null
  try{
   let tabs=await list(repl,id)
   const mark=async(role,t)=>{try{if(s.tag&&!taggedOnce.has(t.targetId)&&await tagTab(repl,id,t.targetId,s.tag,role,t.url))taggedOnce.add(t.targetId)}catch{}}
   const initial=ts=>ts.filter(t=>t.targetId!==s.chat&&t.targetId!==s.quota)
   const checker=role=>role==='chat'?u=>validChat(id,u,home):u=>validQuota(id,u)
   for(const nextRole of ['chat','quota']){
    role=nextRole;if(role==='quota')chatVerified=true
    const check=checker(role),known=tabs.find(t=>t.targetId===s[role]),other=role==='chat'?'quota':'chat'
    if(known){if(!check(known.url))return fail('tab_changed');await mark(role,known);continue}
    const unknown=initial(tabs),candidates=unknown.filter(t=>check(t.url))
    // Gemini roles have distinct paths. Muse root chat/settings do not.
    if(id==='gemini-agent'&&candidates.length){
     const tagged=candidates.length>1?await taggedTabs(repl,id,candidates,s.tag,role):[]
     const chosen=tagged.length===1?tagged[0]:candidates.length===1?candidates[0]:null
     if(chosen){s={...s,[role]:chosen.targetId};write(home,id,s);await mark(role,chosen);continue}
    }
    if(id==='muse'&&unknown.length){
     const tagged=await taggedTabs(repl,id,candidates,s.tag,role)
     if(tagged.length===1){s={...s,[role]:tagged[0].targetId};write(home,id,s);await mark(role,tagged[0]);continue}
     // If another role is uniquely tagged, it is not an unknown candidate for this role.
     const otherTagged=await taggedTabs(repl,id,unknown,s.tag,other)
     if(role==='chat'&&tabs.length===1&&candidates.length===1&&tagged.length===0&&otherTagged.length===0&&candidates[0].url==='https://muse.ai/'&&await isCleanMuse(repl,candidates[0].targetId)){
      s={...s,chat:candidates[0].targetId};write(home,id,s);await mark(role,candidates[0]);continue
     }
     if(tagged.length>1||otherTagged.length!==unknown.length||otherTagged.length!==1){return fail('multiple_tabs')}
    }
    if(id==='gemini-agent'&&candidates.length>1){return fail('multiple_tabs')}
    const at=now(),opens=s.opens.filter(t=>at-t<3600000)
    if(opens.length>=4||opens.some(t=>at-t<0))return fail('no_tab')
    // Persist before the OS action, so failed launches cannot produce an unlimited tab storm.
    s={...s,opens:[...opens,at]};write(home,id,s)
    const before=new Set(tabs.map(t=>t.targetId)),url=role==='chat'?chatURL(id,home):quotaURL(id)
    if(!url)return fail('tab_changed')
    open(url)
    let found
    for(let i=0;i<8;i++){
     await delay(1000);tabs=await list(repl,id)
     const added=tabs.filter(t=>!before.has(t.targetId))
     if(added.length>1){return fail('multiple_tabs')}
     if(added.length===1&&check(added[0].url)&&added[0].targetId!==s[other]){found=added[0];break}
    }
    if(!found)return fail('no_tab')
    s={...s,[role]:found.targetId};write(home,id,s)
    await mark(role,found)
   }
   const existing=quotaBinding(id,home)
   let quotaUpdated=false
   if(existing?.targetId!==s.quota||existing.route!==quotaURL(id)){
    quotaUpdated=await bind(id,{targetId:s.quota,route:quotaURL(id)},repl,{home,now})
   }
   return lastResult={enabled:true,chat:s.chat,quotaUpdated,quotaPending:!quotaUpdated&&quotaBinding(id,home)?.targetId!==s.quota}
  }catch(e){return fail(e?.problem||'tab_changed')}finally{inflight=false}
 }
}
async function main(){
 const [action,gChat,gQuota,mChat,mQuota,...extra]=process.argv.slice(2)
 if(action!=='seed'||extra.length||![gChat,gQuota,mChat,mQuota].every(validId))throw Error('usage')
 const {AsideRepl}=await import('./gemini-agent-bridge.mjs'),repl=new AsideRepl()
 try{
  await seedManagedTabs('gemini-agent',gChat,gQuota,{repl})
  await seedManagedTabs('muse',mChat,mQuota,{repl})
  console.log('ASIDE_MANAGED_TABS_ENABLED')
 }finally{repl.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(()=>{console.error('Managed tab setup failed; verify the four explicit tabs and local u0 profile.');process.exitCode=1})

