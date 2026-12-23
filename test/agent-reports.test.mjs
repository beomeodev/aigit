import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {reportCapture,appendAgentReport,collectAgentReports,explicitReport,digest} from '../agent-reports.mjs'
import {reconcileHistory,makeSpool} from '../pickle-slack-bridge.mjs'
const temp=t=>{const d=mkdtempSync(path.join(tmpdir(),'agent-report-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d}
const row=(id,text)=>({id,text})
test('browser baseline, stable reply, duplicate after restart, distinct identical messages, direct marker excluded',async t=>{
 const home=temp(t);let now=0;let c=reportCapture(home,'gemini-agent','room',{now:()=>now,quiet:4});const events=[],deliver=async x=>events.push(x)
 const old=row('old','existing private history'),one=row('one','scheduled report'),two=row('two','scheduled report'),marked=row('three','ordinary reply\nAIGIT-REPLY-123abc')
 assert.equal((await c.scan([old],deliver)).state,'baseline')
 await c.scan([old,one],deliver);now=5;await c.scan([old,one],deliver);assert.equal(events.length,1)
 c=reportCapture(home,'gemini-agent','room',{now:()=>now,quiet:4})
 await c.scan([old,one,two,marked],deliver);now=10;await c.scan([old,one,two,marked],deliver);assert.equal(events.length,2);assert.notEqual(events[0].eventKey,events[1].eventKey)
 await c.scan([old,one,two,marked],deliver);assert.equal(events.length,2)
 await assert.rejects(c.scan([row('unknown','other history')],deliver),/report_capture_gap/)
})
test('hold prevents uncertain reply, checkpoint only commits after delivery and replay key stable',async t=>{
 const home=temp(t);let now=0;const c=reportCapture(home,'muse','thread',{now:()=>now,quiet:4}),old=row('old','baseline'),next=row('new','report');await c.scan([old],async()=>{})
 assert.equal(c.hold(),true);await assert.rejects(c.scan([old,next],async()=>{}),/report_capture_held/);c.release()
 await c.scan([old,next],async()=>{});now=10;let key
 await assert.rejects(c.scan([old,next],async e=>{key=e.eventKey;throw Error('offline')}),/offline/)
 await c.scan([old,next],async e=>assert.equal(e.eventKey,key))
})
test('only private matching seat; independent message; dedup and explicit marker',()=>{
 const p={id:'abcdef',state:'joined',name:'Muse',machine:'muse',harness:'muse'},r={id:'1234abcd',kind:'chat',status:'talking',people:[p],messages:[],active:{abcdef:1}}
 const post=(r,from,text,kind,by)=>r.messages.push({n:r.messages.length+1,from,text,kind,by,at:123})
 const e={provider:'muse',eventKey:digest('event'),text:'@all report'}
 assert.equal(appendAgentReport(r,p,e,post).duplicate,false);assert.equal(appendAgentReport(r,p,e,post).duplicate,true);assert.deepEqual(r.active,{abcdef:1})
 assert.equal(collectAgentReports([r]).entries.length,1);assert.throws(()=>appendAgentReport(r,p,{...e,text:'changed'},post),/report_id_conflict/)
 assert.throws(()=>appendAgentReport({...r,people:[p,{}]},p,e,post),/invalid_report_target/)
 assert.deepEqual(explicitReport('CROWN_REPORT task-123456\ntext'),{sourceId:'task-123456',text:'text'});assert.equal(explicitReport('ordinary text'),null)
})
test('Slack reconciles missed event, ignores unrelated author, checkpoint overlap survives restart',async t=>{
 const home=temp(t),c={team:'T123456',channel:'C123456',user:'U123456',since:1700000000,botToken:'test'},spool=makeSpool(c,{home})
 const old=1700000005000,requests=[]
 const call=async(method,token,args)=>{if(method==='auth.test')return {team_id:c.team,bot_id:'B123',user_id:'Uother'};if(method==='conversations.info')return {channel:{id:c.channel,is_private:true,is_member:true}};requests.push(args);return {messages:[{type:'message',user:c.user,ts:'1700000001.000000',text:'CROWN_PICKLE_REPORT\nreport'},{type:'message',user:'Uother',ts:'1700000002.000000',text:'CROWN_PICKLE_REPORT\nignore'}]}}
 await reconcileHistory(c,spool,{home,call,now:()=>old});assert.equal(spool.size(),1);await reconcileHistory(c,spool,{home,call,now:()=>old+10000});assert.equal(spool.size(),1);assert.equal(requests[1].oldest,String(c.since))
})
