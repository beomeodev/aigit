// Independent Pickle scheduled-shell transport. Neither Slack nor the AIGIT
// owner token is reachable through the worker listener.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {atomic} from './pickle-slack-common.mjs'
import {HOME} from './settings.mjs'
const token=()=>randomBytes(32).toString('hex')
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const secret=/^[a-f0-9]{64}$/
const fail=(code,status=400)=>{throw Object.assign(Error(code),{status})}
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys.sort().join(',')
const validText=(s,n)=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=n
const equal=(a,b)=>typeof a==='string'&&secret.test(a)&&secret.test(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
const base=path.join(HOME,'pickle-inbox')
const read=file=>{const stat=fs.lstatSync(file);if(!stat.isFile()||(stat.mode&0o077)!==0||stat.size>20_000_000)fail('unsafe_store',503);return JSON.parse(fs.readFileSync(file,'utf8'))}
export function init(dir=base){
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const st=fs.lstatSync(dir);if(!st.isDirectory()||(st.mode&0o077)!==0)fail('unsafe_directory')
 for(const [name,value] of [['credentials.json',{owner:token(),worker:token()}],['queue.json',{version:1,lastPoll:null,jobs:[]}]]) {
  const f=path.join(dir,name)
  if(!fs.existsSync(f)){const fd=fs.openSync(f,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
 }
 return {ok:true}
}
export function inbox({dir=base,now=Date.now}={}){
 const cf=path.join(dir,'credentials.json'),qf=path.join(dir,'queue.json')
 function credentials(){const c=read(cf);if(!exact(c,['owner','worker'])||!secret.test(c.owner)||!secret.test(c.worker)||c.owner===c.worker)fail('invalid_credentials',503);return c}
 function state(){const v=read(qf);if(v.version!==1||!Array.isArray(v.jobs)||v.jobs.length>1000||new Set(v.jobs.map(j=>j.id)).size!==v.jobs.length||v.jobs.some(j=>!uuid.test(j.id)||!['pending','claimed','answered','cancelled','expired','uncertain','abandoned'].includes(j.state)))fail('invalid_queue',503);return v}
 let lastCheckAt=null
 const save=v=>atomic(qf,v)
 const expire=v=>{for(const j of v.jobs)if(j.expiresAt<=now()){if(j.state==='pending')j.state='expired';else if(j.state==='claimed')j.state='uncertain'}}
 const meta=j=>({id:j.id,state:j.state,createdAt:j.createdAt,expiresAt:j.expiresAt,claimedAt:j.claimedAt??null,answeredAt:j.answeredAt??null})
 const get=(v,id)=>{if(!uuid.test(id))fail('invalid_id');const j=v.jobs.find(j=>j.id===id);if(!j)fail('unknown_job',404);return j}
 function owner(action,b){
  const v=state();expire(v)
  if(action==='status'&&exact(b,[])){save(v);return {lastPoll:v.lastPoll,lastCheckAt,jobs:v.jobs.map(meta)}}
  if(action==='enqueue'&&exact(b,['id','text','ttlMinutes'])){
   if(!uuid.test(b.id)||!validText(b.text,8000)||Buffer.byteLength(JSON.stringify(b.text))>18000||!Number.isInteger(b.ttlMinutes)||b.ttlMinutes<10||b.ttlMinutes>120)fail('invalid_job')
   const old=v.jobs.find(j=>j.id===b.id)
   if(old){if(old.text!==b.text||old.ttlMinutes!==b.ttlMinutes)fail('id_conflict',409);save(v);return meta(old)}
   if(v.jobs.length>=1000||v.jobs.filter(j=>['pending','claimed','uncertain'].includes(j.state)).length>=20)fail('queue_full',409)
   const j={id:b.id,text:b.text,ttlMinutes:b.ttlMinutes,state:'pending',createdAt:now(),expiresAt:now()+b.ttlMinutes*60000};v.jobs.push(j);save(v);return meta(j)
  }
  if(action==='result'&&exact(b,['id'])){const j=get(v,b.id);save(v);return {...meta(j),...(j.state==='answered'?{answer:j.answer}:{})}}
  if(action==='abandon'&&exact(b,['id'])){const j=get(v,b.id);if(j.state!=='uncertain')fail('not_uncertain',409);j.state='abandoned';save(v);return meta(j)}
  if(action==='cancel'&&exact(b,['id'])){const j=get(v,b.id);if(j.state!=='pending'&&j.state!=='cancelled')fail('already_claimed_or_terminal',409);j.state='cancelled';save(v);return meta(j)}
  fail('not_allowed',403)
 }
 function worker(action,b){
  const v=state();expire(v)
  // check.sh is a read-only trigger. It reveals no job data and does not
  // persist expiry, timestamps, claims, or other queue changes.
  if(action==='peek'&&exact(b,[])){
   lastCheckAt=now() // telemetry only, never persist or alter the queue
   const blocked=v.jobs.some(j=>j.state==='claimed'||j.state==='uncertain')
   return {available:!blocked&&v.jobs.some(j=>j.state==='pending'),blocked}
  }
  if(action==='claim'&&exact(b,[])){
   v.lastPoll=now()
   // No lease-based redelivery. Lost claim response or worker crash means
   // uncertainty, not permission to repeat an external action.
   if(v.jobs.some(j=>j.state==='claimed'||j.state==='uncertain')){save(v);return {job:null,blocked:true}}
   const j=v.jobs.find(j=>j.state==='pending');if(!j){save(v);return {job:null}}
   j.state='claimed';j.claim=token();j.claimedAt=now();save(v)
   return {job:{id:j.id,text:j.text,claim:j.claim,expiresAt:j.expiresAt}}
  }
  if(action==='reply'&&exact(b,['id','claim','answer'])){
   const j=get(v,b.id);if(!equal(b.claim,j.claim)||!validText(b.answer,5800))fail('invalid_receipt',403)
   if(j.state==='answered'){if(j.answer!==b.answer)fail('receipt_conflict',409);return {...meta(j),duplicate:true}}
   if(!['claimed','uncertain'].includes(j.state))fail('invalid_state',409)
   j.state='answered';j.answer=b.answer;j.answeredAt=now();save(v);return meta(j)
  }
  fail('not_allowed',403)
 }
 return {authenticate:(role,key)=>equal(key,credentials()[role]),owner,worker}
}
export function listener(service,role){
 return http.createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
  const send=(status,obj)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(obj))}
  try{
   if(req.method!=='POST'||!/^\/[a-z]+$/.test(req.url))fail('not_allowed',404)
   const key=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
   if(!service.authenticate(role,key))fail('unauthorized',401)
   if(req.headers['content-type']!=='application/json')fail('invalid_content_type',415)
   let chunks=[],n=0;for await(const c of req){n+=c.length;if(n>24000){send(413,{error:'too_large'});return}chunks.push(c)}
   let b;try{b=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{fail('invalid_json')}
   if(!service.authenticate(role,key))fail('unauthorized',401)
   send(200,service[role](req.url.slice(1),b))
  }catch(e){send(e.status||503,{error:e.status?e.message:'unavailable'})}
 })
}
const ports={worker:48632,owner:48633}
async function main([cmd,...args]){
 if(cmd==='init'){console.log(JSON.stringify(init()));return}
 if(cmd==='run'){
  const s=inbox();s.authenticate('owner','');const servers=[]
  try{for(const role of ['owner','worker']){const server=listener(s,role);servers.push(server);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(ports[role],'127.0.0.1',resolve)})}}
  catch(e){for(const x of servers)x.close();throw e}
  console.log('Pickle Inbox: loopback worker 48632, owner 48633; Slack unchanged');return
 }
 if(cmd==='worker-key'){console.log(read(path.join(base,'credentials.json')).worker);return}
 const c=read(path.join(base,'credentials.json'))
 const body=cmd==='enqueue'?{id:args[0]||randomUUID(),ttlMinutes:30,text:(await stdin()).trim()}:['result','cancel','abandon'].includes(cmd)?{id:args[0]}:cmd==='status'?{}:fail('usage')
 const r=await fetch('http://127.0.0.1:'+ports.owner+'/'+cmd,{method:'POST',headers:{authorization:'Bearer '+c.owner,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000),redirect:'error'})
 console.log(JSON.stringify(await r.json()));if(!r.ok)process.exitCode=1
}
async function stdin(){let s='';for await(const b of process.stdin){s+=b;if(s.length>6000)fail('input_too_long')}return s}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename))main(process.argv.slice(2)).catch(e=>{console.error(e.status?e.message:'inbox_unavailable');process.exitCode=1})
