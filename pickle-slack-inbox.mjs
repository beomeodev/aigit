// Owner-only server adapter. Reports are source-labelled, never owner messages or calls.
import { binding,readConfig,stamp,reportText,eventKey,NAME,MUX } from './pickle-slack-common.mjs'
const fail=(m,c=400)=>{throw Object.assign(Error(m),{c})}
const same=(a,b)=>binding(a)&&binding(b)&&['team','channel','user'].every(k=>a[k]===b[k])
export function pickleSlackInbox({rooms,R,save,bump,config=readConfig}){
 let onlineAt=0,problem='offline'
 function validRoom(r,c){return r&&r.id===c.room&&same(r.pickleSlack,c)&&R.isChat(r)&&!r.archived&&r.status!=='done'&&!r.plugins&&r.via!=='plugin'&&r.people.length===1&&r.people[0].state==='joined'&&r.people[0].machine==='tool'&&r.people[0].mux===MUX&&r.people[0].name===NAME}
 function status(){const c=config(),r=c&&rooms.get(c.room);return {state:!c?'unconfigured':!validRoom(r,c)?'room_unavailable':Date.now()-onlineAt<60000?problem:'offline',room:c?.room||null}}
 function init(b){if(!binding(b))fail('Slack 워크스페이스·채널·사용자 ID를 확인하세요.');const old=[...rooms.values()].filter(r=>same(r.pickleSlack,b));if(old.length>1)fail('보고방이 중복되어 중단합니다.',409);if(old.length){if(!validRoom(old[0],{...b,room:old[0].id}))fail('기존 보고방을 확인하세요. 자동으로 다시 만들지 않습니다.',409);return {room:old[0].id}}const r=R.newChat({who:[{name:NAME,machine:'tool',harness:'pickle-slack',mux:MUX}]});r.title='CROWN 피클 보고함';r.pickleSlack={team:b.team,channel:b.channel,user:b.user};r.plugins=false;r.ready=true;r.readN=0;rooms.set(r.id,r);try{save(r)}catch(e){rooms.delete(r.id);throw e}return {room:r.id}}
 function handle(b){if(b?.action==='init')return init(b);const c=config();if(!c)fail('피클 Slack 브리지 미설정',409);if(b?.room!==c.room)fail('지정한 보고방만 사용할 수 있습니다.',403);const r=rooms.get(c.room);if(!validRoom(r,c))fail('피클 보고방이 닫혔거나 참가자·권한이 바뀌었습니다.',409);if(b.action==='heartbeat'){if(!['online','offline','waiting','queue_full'].includes(b.state))fail('상태 오류');onlineAt=Date.now();problem=b.state;return {ok:true}}
 if(b.action!=='ingest'||!same(b.event,c)||!stamp(b.event.ts)||Number(b.event.ts)<c.since||!reportText(b.event.text))fail('허용된 보고 형식이 아닙니다.',403);const key=eventKey(b.event);if(r.messages.some(m=>m.slackReport===key))return {ok:true,duplicate:true};const p=r.people[0];const previous=r.messages.length,oldHops=r.hops;R.chatPost(r,p,'[Slack 보고 · 발신 주체 별도 인증되지 않음]\n'+reportText(b.event.text),{wake:false});r.messages.at(-1).slackReport=key;r.messages.at(-1).slackSource={team:c.team,channel:c.channel,ts:b.event.ts};try{save(r)}catch(e){r.messages.splice(previous);r.hops=oldHops;throw e}bump(r);return {ok:true,duplicate:false}}
 return {handle,status}
}
