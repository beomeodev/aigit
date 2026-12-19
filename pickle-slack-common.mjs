// Dedicated, report-only Slack envelope. Never trust a Slack message as the room owner.
import fs from 'node:fs'
import path from 'node:path'
import { createHash,randomBytes } from 'node:crypto'
import { HOME } from './settings.mjs'
export const NAME='피클 보고 (Slack)', MUX='pickle-slack-inbox', PREFIX='CROWN_PICKLE_REPORT', LIMIT=5800
export const cfgFile=()=>path.join(HOME,'pickle-slack.json')
export const slackId=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'[A-Z0-9]{5,32}$').test(v)
export const stamp=v=>typeof v==='string'&&/^\d{10,12}\.\d{6}$/.test(v)
export function binding(x){return !!x&&slackId(x.team,'T')&&slackId(x.channel,'[CG]')&&slackId(x.user,'[UW]')}
export function readConfig(){try{const c=JSON.parse(fs.readFileSync(cfgFile(),'utf8'));return binding(c)&&/^[a-f0-9]{8}$/.test(c.room)&&typeof c.appToken==='string'&&/^xapp-[\w-]+$/.test(c.appToken)&&typeof c.botToken==='string'&&/^xoxb-[\w-]+$/.test(c.botToken)&&Number.isFinite(c.since)&&c.since>0?c:null}catch{return null}}
export function atomic(file,value){const tmp=file+'.'+randomBytes(6).toString('hex')+'.tmp';fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});try{const fd=fs.openSync(tmp,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.renameSync(tmp,file);try{const d=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(d)}finally{fs.closeSync(d)}}catch{ /* directory fsync is not supported on every platform */ }}finally{fs.rmSync(tmp,{force:true})}}
export const eventKey=e=>createHash('sha256').update([e.team,e.channel,e.ts].join(':')).digest('hex')
// Pickle sometimes sends a shell-style leading dollar and a literal backslash-n.
// Accept only the explicit, anchored report marker with a real separator.
export function reportText(v){
 if(typeof v!=='string'||v.length>LIMIT+PREFIX.length+16)return null
 const marker=/^\$?CROWN_PICKLE_REPORT(?:\r?\n|\\n|[ \t]+)/.exec(v)
 if(!marker)return null
 const s=v.slice(marker[0].length).trim()
 return s&&s.length<=LIMIT?s:null
}
export function normalizeEvent(payload,c){const e=payload?.event;if(payload?.type!=='event_callback'||payload.team_id!==c.team||e?.type!=='message'||e.channel!==c.channel||e.channel_type&&e.channel_type!=='group'||e.user!==c.user||e.subtype||e.bot_id||e.hidden||!stamp(e.ts)||Number(e.ts)<c.since||!reportText(e.text))return null;return {team:c.team,channel:c.channel,user:c.user,ts:e.ts,text:e.text}}
