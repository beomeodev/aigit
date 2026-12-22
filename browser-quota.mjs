// F43: read or refresh an explicitly bound, already-open settings tab.
// Never navigate the agent chat tab or login, prompt, or purchase. Fail closed on ambiguity.
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {HOME} from './settings.mjs'
const ORIGINS={'gemini-agent':'https://gemini.google.com',muse:'https://muse.ai'}
const files=(home,id)=>path.join(home,'browser-quota-'+id+'.json')
const bindFile=(home,id)=>path.join(home,'browser-quota-tab-'+id+'.json')
const idOK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v)
const route=(id,raw)=>{try{const u=new URL(raw);return u.origin===ORIGINS[id]&&!u.username&&!u.password?u.origin+u.pathname:null}catch{return null}}
const write=(file,data)=>{fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});fs.renameSync(file+'.tmp',file)}
export function quotaBinding(id,home=HOME){
 try{const b=JSON.parse(fs.readFileSync(bindFile(home,id),'utf8'));return idOK(b.targetId)&&route(id,b.route)===b.route?b:null}catch{return null}
}
// Self-contained function runs inside the settings page; raw page text never leaves the page.
// Keep explicit semicolons: AsideRepl.run replaces source newlines with spaces.
export function parseQuotaPage(id,raw,now){
 const lines=String(raw||'').split(/\n/).map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean);
 if(lines.length>400)return null;
 const one=re=>{const a=lines.map((s,i)=>re.test(s)?i:-1).filter(i=>i>=0);return a.length===1?a[0]:-1};
 const percent=s=>{const a=[...s.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%\s*사용(?:됨|함)/g)];if(a.length!==1)return null;const n=Number(a[0][1]);return n>=0&&n<=100?n:null};
 const day=new Date(now+9*3600000),year=day.getUTCFullYear(),month=day.getUTCMonth()+1,date=day.getUTCDate();
 const dateAt=(y,m,d,h=0,min=0)=>{const value=Date.UTC(y,m-1,d,h,min)-9*3600000;const k=new Date(value+9*3600000);return k.getUTCFullYear()===y&&k.getUTCMonth()+1===m&&k.getUTCDate()===d?value:NaN};
 const dateLabel=(m,d)=>{for(const y of [year,year+1]){const a=dateAt(y,m,d);if(Number.isFinite(a)&&a+86400000>now&&a-now<8*86400000)return {year:y,value:a,date:[y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-')}}return null};
 const reset=(s,weekly)=>{
  const matches=[...s.matchAll(/(?:(\d{1,2})월\s*(\d{1,2})일\s*)?(오전|오후)\s*(\d{1,2}):(\d{2})에\s*초기화/g)];if(matches.length!==1)return null;
  const [,m,d,amp,h0,min0]=matches[0],h=Number(h0),min=Number(min0);if(h<1||h>12||min>59)return null;
  const hr=h%12+(amp==='오후'?12:0);
  let t;if(m){const dt=dateLabel(Number(m),Number(d));if(!dt)return null;t=dateAt(dt.year,Number(m),Number(d),hr,min)}
  else{if(weekly)return null;t=dateAt(year,month,date,hr,min);if(t<=now)t+=86400000}
  return t>now&&t-now<=(weekly?8*86400000:6*3600000)?t:null;
 };
 const win=(label,used,resetAt,extra={})=>({label,remaining:100-used,resetAt,observedAt:now,source:id==='muse'?'muse-web':'gemini-web',denied:used===100,...extra});
 if(id==='gemini-agent'){
  if(one(/^사용량 한도(?:\s+PRO|\s+ULTRA|\s+PLUS)?$/)<0)return null;
  const a=one(/^현재 사용량(?:\s.*)?$/),b=one(/^주간 한도(?:\s.*)?$/);if(a<0||b<=a)return null;
  const first=lines.slice(a,b).join(' '),second=lines.slice(b,b+8).join(' ');
  const u=percent(first),v=percent(second),r=reset(first,false),q=reset(second,true);
  return u!==null&&v!==null&&r&&q?[win('5시간',u,r),win('주간',v,q)]:null;
 }
 if(id==='muse'){
  const usage=one(/^사용량$/),general=lines.map((line,i)=>line==='일반'?i:-1).filter(i=>i>=0);
  if(usage<0||general.length<1||general.length>2||general.some(i=>i>=usage))return null;
  const a=one(/^(?:무료 요금제|Power|Max|파워|맥스)(?:\s.*)?$/),b=one(/^추가 토큰(?:\s.*)?$/);
  if(a<=usage||b>=0&&b<=a)return null;
  const first=lines.slice(a,b>a?b:a+6).join(' '),u=percent(first),m=[...first.matchAll(/(\d{1,2})월\s*(\d{1,2})일에\s*주간 한도가 재설정됩니다/g)];
  if(u===null||m.length!==1)return null;
  const d=dateLabel(Number(m[0][1]),Number(m[0][2]));if(!d)return null;
  const rows=[win('주간',u,null,{resetDate:d.date})];
  if(b>a){
   const e=lines.slice(b,b+5).join(' '),v=percent(e),t=[...e.matchAll(/토큰\s*([\d,.]+)\s*(억|만|천)?\s*개\s*남음/g)];
   if(v!==null&&t.length===1&&e.includes('만료일 없음')){
    const tokens=Number(t[0][1].replace(/,/g,''))*({'억':1e8,'만':1e4,'천':1e3}[t[0][2]]||1);
    if(Number.isSafeInteger(tokens)&&tokens>=0)rows.push(win('추가 토큰',v,null,{remainingTokens:tokens}));
   }
  }
  return rows;
 }
 return null;
}

function validate(id,rows,now){
 if(!Array.isArray(rows)||rows.length<1||rows.length>2)return false
 const labels=id==='muse'?['주간','추가 토큰']:['5시간','주간']
 return new Set(rows.map(w=>w?.label)).size===rows.length&&rows.every(w=>w&&labels.includes(w.label)&&w.source===(id==='muse'?'muse-web':'gemini-web')&&Number.isFinite(w.remaining)&&w.remaining>=0&&w.remaining<=100&&Number.isSafeInteger(w.observedAt)&&w.observedAt>0&&w.observedAt<=now&&typeof w.denied==='boolean'&&(w.resetAt===null||Number.isSafeInteger(w.resetAt)&&w.resetAt>w.observedAt)&&(!Object.hasOwn(w,'resetDate')||id==='muse'&&w.label==='주간'&&/^\d{4}-\d{2}-\d{2}$/.test(w.resetDate))&&(!Object.hasOwn(w,'remainingTokens')||id==='muse'&&w.label==='추가 토큰'&&Number.isSafeInteger(w.remainingTokens)&&w.remainingTokens>=0))&& (id==='muse'?rows.some(w=>w.label==='주간'):rows.length===2)
}
// Muse renders its settings as a modal over an otherwise interactive chat page.
// Read only the unique visible modal, never the background conversation/composer.
// Keep explicit semicolons for Aside's single-line transport.
export function quotaPageText(id,doc=document){
 const visible=e=>{const r=e.getBoundingClientRect(),s=doc.defaultView?.getComputedStyle(e);return r.width>0&&r.height>0&&s?.visibility!=='hidden'&&s?.display!=='none'&&!e.closest('[aria-hidden="true"]')};
 let root=doc.body;
 if(id==='muse'){
  const dialogs=[...doc.querySelectorAll('dialog,[role="dialog"]')].filter(visible);
  if(dialogs.length!==1)return null;
  root=dialogs[0];
 }else if(id!=='gemini-agent')return null;
 if(!root||[...root.querySelectorAll('textarea,[contenteditable="true"]')].some(visible))return null;
 return root.innerText;
}

async function readTab(id,b,repl,now,refresh=false){
 const origin=ORIGINS[id];if(!origin||!idOK(b.targetId))return null;
 if(refresh&&b.route!==(id==='muse'?'https://muse.ai/':'https://gemini.google.com/usage'))return null;
 const arg=JSON.stringify({id,now,target:b.targetId,route:b.route,origin,refresh});
 return repl.run(`const a=${arg}; const safe=u=>{try{const p=new URL(u);return p.origin===a.origin&&!p.username&&!p.password?p.origin+p.pathname:null}catch{return null}}; const ts=await listBrowserTabs();const t=ts.filter(x=>x.targetId===a.target&&safe(x.url)===a.route);if(t.length!==1||!ts.some(x=>x.targetId!==a.target&&safe(x.url)))return null;const tab=await attachBrowserTab(a.target);if(safe(tab.url())!==a.route)return null;
 const read=()=>tab.evaluate(({id,now})=>{const text=(${quotaPageText})(id);return text===null?null:(${parseQuotaPage})(id,text,now)},{id:a.id,now:a.now});
 if(!a.refresh)return await read();
 const before=await tab.evaluate(()=>{const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0};const drafts=[...document.querySelectorAll('textarea,[contenteditable="true"]')].filter(vis).some(e=>String(e.value??e.textContent??'').trim());const busy=[...document.querySelectorAll('[data-message-item][aria-busy="true"],[data-message-item] [aria-busy="true"]')].some(vis)||[...document.querySelectorAll('button,[role="button"]')].filter(vis).some(e=>/^(?:응답 중지|생성 중지|Stop(?: response| generating)?)$/i.test(e.getAttribute('aria-label')||e.innerText||''));return drafts||busy?null:performance.timeOrigin});
 if(typeof before!=='number'||safe(tab.url())!==a.route)return null;
 await tab.goto(tab.url());
 let reloaded=false;for(let i=0;i<16;i++){if(safe(tab.url())!==a.route)return null;if(await tab.evaluate(()=>performance.timeOrigin)>before){reloaded=true;break}await sleep(500)}if(!reloaded)return null;
 if(a.id==='muse'){
  const settings=tab.getByRole('button',{name:'설정',exact:true});let opened=false;for(let i=0;i<16;i++){if(safe(tab.url())!==a.route)return null;if(await settings.count()===1){await settings.click();opened=true;break}await sleep(500)}if(!opened)return null;
  let selected=false;for(let i=0;i<12;i++){if(safe(tab.url())!==a.route)return null;selected=await tab.evaluate(()=>{const items=[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim()==='설정'&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0);if(items.length!==1)return false;items[0].click();return true});if(selected)break;await sleep(500)}if(!selected)return null;
 }
 for(let i=0;i<16;i++){if(safe(tab.url())!==a.route)return null;const rows=await read();if(rows)return rows;await sleep(500)}return null;`,60000);
}
// Only the explicitly managed settings target may be registered; a successful fresh
// reload and parsed quota are required before replacing the last good evidence.
export async function refreshQuotaBinding(id,b,repl,{home=HOME,now=Date.now}={}){
 try{
  const rows=await readTab(id,b,repl,now(),true)
  if(!validate(id,rows,now()))return false
  fs.mkdirSync(home,{recursive:true,mode:0o700});write(bindFile(home,id),b);write(files(home,id),rows)
  return true
 }catch{return false}
}
export function browserQuotaCollector(id,repl,{home=HOME,now=Date.now}={}){
 let last=-Infinity,lastTarget=null,inflight=false,success=false
 return async()=>{
  const at=now(),b=quotaBinding(id,home)
  if(!b||inflight||(lastTarget===b.targetId&&at-last<(success?15:1)*60000))return false
  last=at;lastTarget=b.targetId;inflight=true;success=false
  try{const rows=await readTab(id,b,repl,at,true);if(!validate(id,rows,now()))return false;write(files(home,id),rows);success=true;return true}catch{return false}finally{inflight=false}
 }
}
export function mergeBrowserQuota(agents,home=HOME,now=Date.now()){
 return agents.map(a=>{if(!Object.hasOwn(ORIGINS,a.id))return a;try{const rows=JSON.parse(fs.readFileSync(files(home,a.id),'utf8'));if(!validate(a.id,rows,now))return a;return {...a,quota:{windows:rows.map(w=>({...w,fresh:now-w.observedAt<30*60000&&(w.resetAt===null||w.resetAt>now)}))}}}catch{return a}})
}
async function main(){
 const [action,id,target]=process.argv.slice(2),{AsideRepl}=await import('./gemini-agent-bridge.mjs'),repl=new AsideRepl()
 try{
  if(action==='list'){console.log(JSON.stringify(await repl.run("return (await listBrowserTabs()).filter(t=>['https://gemini.google.com','https://muse.ai'].some(o=>{try{return new URL(t.url).origin===o}catch{return false}})).map(t=>({targetId:t.targetId,origin:new URL(t.url).origin,path:new URL(t.url).pathname}))"),null,2));return}
  if(action==='refresh'&&Object.hasOwn(ORIGINS,id)&&!target){const b=quotaBinding(id);if(!b)throw Error('binding');const rows=await readTab(id,b,repl,Date.now(),true);if(!validate(id,rows,Date.now()))throw Error('quota');write(files(HOME,id),rows);console.log(JSON.stringify(rows,null,2));return}
  if(action!=='bind'||!Object.hasOwn(ORIGINS,id)||!idOK(target))throw Error('usage')
  const tabs=await repl.run(`return (await listBrowserTabs()).filter(t=>t.targetId===${JSON.stringify(target)}).map(t=>({targetId:t.targetId,url:t.url}))`)
  const r=tabs?.length===1&&route(id,tabs[0].url);if(!r)throw Error('tab')
  const b={targetId:target,route:r},rows=await readTab(id,b,repl,Date.now());if(!validate(id,rows,Date.now()))throw Error('quota')
  fs.mkdirSync(HOME,{recursive:true,mode:0o700});write(bindFile(HOME,id),b);write(files(HOME,id),rows);console.log(JSON.stringify(rows,null,2))
 }catch{console.error('설정 전용 탭 및 사용량 형식을 확인해 주세요. 대화 탭은 변경하지 않았습니다.');process.exitCode=1}finally{repl.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)void main().catch(()=>{process.exitCode=1})
