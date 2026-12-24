// macOS owner-only installer. Preserve queue and keys; never change Funnel or Slack.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {HOME} from '../settings.mjs'
import {ownerClient,ECHO_ID} from '../pickle-inbox-room.mjs'
const label='com.aigit.pickle-inbox', root=path.resolve(import.meta.dirname,'..')
const dir=path.join(HOME,'pickle-inbox'), file=path.join(os.homedir(),'Library','LaunchAgents',label+'.plist')
const domain='gui/'+process.getuid(), service=domain+'/'+label
const str=s=>'<string>'+String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</string>'
const plist='<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key>'+str(label)+'<key>ProgramArguments</key><array>'+[process.execPath,path.join(root,'pickle-inbox.mjs'),'run'].map(str).join('')+'</array><key>WorkingDirectory</key>'+str(root)+'<key>EnvironmentVariables</key><dict><key>AGENTTALK_HOME</key>'+str(HOME)+'</dict><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>15</integer><key>StandardOutPath</key>'+str(path.join(dir,'launchd.log'))+'<key>StandardErrorPath</key>'+str(path.join(dir,'launchd.err.log'))+'</dict></plist>\n'
const exec=(bin,args)=>execFileSync(bin,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function main(){
 if(process.platform!=='darwin')throw Error('macOS only')
 const call=ownerClient(HOME),s=await call('status'),proof=await call('result',{id:ECHO_ID})
 if(proof.state!=='answered'||proof.answer!=='F62-PICKLE-E2E-OK'||!Array.isArray(s.jobs)||s.jobs.some(j=>['pending','claimed','uncertain'].includes(j.state)))throw Error('queue_not_idle_or_unverified')
 fs.mkdirSync(path.dirname(file),{recursive:true})
 if(fs.existsSync(file)){const st=fs.lstatSync(file);if(!st.isFile()||fs.readFileSync(file,'utf8')!==plist)throw Error('existing_launchagent_conflict')}
 else fs.writeFileSync(file,plist,{flag:'wx',mode:0o600})
 let loaded=false;try{exec('/bin/launchctl',['print',service]);loaded=true}catch{}
 if(!loaded){
  const pid=exec('/usr/sbin/lsof',['-nP','-tiTCP:48632','-sTCP:LISTEN'])
  if(!/^\d+$/.test(pid)||pid!==exec('/usr/sbin/lsof',['-nP','-tiTCP:48633','-sTCP:LISTEN']))throw Error('unexpected_listener')
  const cwd=exec('/usr/sbin/lsof',['-a','-p',pid,'-d','cwd','-Fn']).split('\n').find(l=>l.startsWith('n'))?.slice(1)
  const cmd=exec('/bin/ps',['-p',pid,'-o','command='])
  if(!cwd||fs.realpathSync(cwd)!==fs.realpathSync(root)||!/(?:^|\/)node pickle-inbox\.mjs run$/.test(cmd))throw Error('unexpected_pilot_process')
  process.kill(Number(pid),'SIGTERM')
  for(let i=0;i<20;i++){try{process.kill(Number(pid),0);await sleep(250)}catch{break}}
  exec('/bin/launchctl',['bootstrap',domain,file])
 }else exec('/bin/launchctl',['kickstart','-k',service])
 let ok=false
 for(let i=0;i<15;i++){try{await call('status');ok=true;break}catch{await sleep(1000)}}
 if(!ok)throw Error('service_not_ready')
 const marker=path.join(dir,'enable-room')
 if(!fs.existsSync(marker))fs.writeFileSync(marker,'F63\n',{flag:'wx',mode:0o600})
 console.log('PICKLE_INBOX_LAUNCHD_OK')
}
main().catch(e=>{console.error('PICKLE_INSTALL_NOT_CONFIRMED:',/^[a-z_ ]+$/.test(e.message)?e.message:'local_service_error');process.exitCode=1})
