// Owner-local automation adapter. No model invocation, external message or public token.
import fs from 'node:fs'
import path from 'node:path'
import {HOME} from './settings.mjs'
import {digest,reportProvider} from './agent-reports.mjs'
async function main(){
 const [provider,event,...extra]=process.argv.slice(2)
 if(extra.length||!['codex','antigravity','dots','bird'].includes(provider)||!/^[A-Za-z0-9_.:-]{8,128}$/.test(event||''))throw Error('usage: node agent-report-cli.mjs AGENT STABLE_EVENT_ID < report.txt')
 const port=Number(process.env.AGENTTALK_PORT||48610),token=fs.readFileSync(path.join(HOME,'owner.token'),'utf8').trim()
 async function request(p,body){const r=await fetch('http://127.0.0.1:'+port+'/api/'+p,{headers:{'x-agenttalk':token,'content-type':'application/json'},redirect:'error',...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('report_request_failed');return r.json()}
 const list=await request('rooms'),matches=[]
 for(const r of list.rooms||[]){if(r.archived||r.status!=='talking'||r.count!==1||!r.hs?.includes(provider)||r.plugins)continue;const detail=await request('rooms/'+r.id+'?peek=1');if(detail.people.length===1&&reportProvider(detail.people[0])===provider&&!detail.crownControllerId&&!detail.crownWorkflowId)matches.push(detail)}
 if(matches.length!==1)throw Error('unique_private_room_required')
 let text='';process.stdin.setEncoding('utf8');for await(const chunk of process.stdin){text+=chunk;if(text.length>6000)throw Error('report_too_long')}
 text=text.trim();if(!text||text.length>5800)throw Error('report_text_required')
 const r=matches[0],out=await request('rooms/'+r.id+'/agent-report',{participantId:r.people[0].id,provider,eventKey:digest(provider+':'+r.id+':'+event),text});console.log(JSON.stringify(out))
}
main().catch(e=>{console.error(/^usage:|^report_[a-z_]+$|^unique_private_room_required$/.test(e.message)?e.message:'report_unavailable');process.exitCode=1})
