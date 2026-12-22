// Explicit owner-provisioned mapping from OAuth guest + client + credential epoch to CROWN capability.
// No forwarded URLs, cookies, room credentials, or generic proxy routes.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {homedir} from 'node:os';
const hash=x=>createHash('sha256').update(x).digest('hex');
const str={type:'string'},uuid={type:'string',format:'uuid'};
const tool=(name,description,properties,required=[],readOnlyHint=true)=>({name:'crown_management_'+name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint,destructiveHint:name==='cleanup_execute'}});
const read=[
 tool('list','일반 위임·할 일·로컬 일정·피클 보고 메타데이터 조회. 금융·ATL 및 원문 제외.',{kind:{type:'string',enum:['delegation','todo','report','event']},search:str,state:str,agent:str,offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:100},month:str},['kind']),
 tool('status','서버·비서 연결·자동화 상태 확인',{}),
 tool('storage','고정 저장소 사용량 및 캐시 후보 계획 (삭제 없음)',{}),
 tool('test_candidates','정확한 F30 테스트 마커 후보 및 연결 영향 조사',{marker:str},['marker'])
];
const write=[tool('change','일반 업무 추적 기록 등록·수정. 실제 외부 실행 없음. requestId는 재시도 시 동일 UUID 사용. body는 CROWN 서비스 정의 필드.',{requestId:uuid,kind:{type:'string',enum:['todo','delegation','event']},id:uuid,body:{type:'object',description:'create: title 등 기존 서비스 필드; change: action, expectedRevision 및 해당 필드'}},['requestId','kind','body'],false)];
const maintain=[
 tool('cleanup_plan','정확한 테스트 보고와 연결된 테스트 할 일 격리 계획. 외부 원본은 보존.',{marker:str,id:uuid,requestId:uuid},['marker','id','requestId'],false),
 tool('cleanup_status','자신의 계획 상태 확인',{planId:uuid},['planId']),
 tool('cleanup_execute','소유자가 로컬에서 정확한 fingerprint를 승인한 계획만 백업·검증 후 격리',{planId:uuid,fingerprint:str},['planId','fingerprint'],false),
 tool('backup_create','CROWN DB 백업 생성 및 검증 (동일 요청 ID 재사용)',{requestId:uuid},['requestId'],false),
 tool('backup_verify','CROWN 관리 백업 무결성 확인',{backupId:str},['backupId'])
];
export function createManagementBridge({home=process.env.CROWN_HOME||path.join(homedir(),'.crown'),port=Number(process.env.CROWN_PORT||48720),fetcher=fetch}={}){
 function grant(me){
  if(!me?.gid||!me.client||!me.salt)return null;
  const identity=hash(JSON.stringify([me.gid,me.client,me.salt]));
  let fd;try{
   fd=fs.openSync(path.join(home,'management-access.json'),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
   const s=fs.fstatSync(fd);if(!s.isFile()||s.nlink!==1||(s.mode&0o077)||s.uid!==process.getuid()||s.size>32768)return null;
   const c=JSON.parse(fs.readFileSync(fd,'utf8'));if(c.version!==1||!Array.isArray(c.grants)||c.grants.length>32)return null;
   const found=c.grants.filter(g=>g.identity===identity);
   return found.length===1&&['read','write','maintain'].includes(found[0].role)&&/^[A-Za-z0-9_-]{43}$/.test(found[0].token)?found[0]:null;
  }catch{return null;}finally{if(fd!==undefined)fs.closeSync(fd);}
 }
 const permitted=g=>g?[...read,...(g.role==='read'?[]:write),...(g.role==='maintain'?maintain:[])]:[];
 function tools(me){return permitted(grant(me));}
 async function call(me,name,args){
  const g=grant(me);if(!permitted(g).some(t=>t.name===name))throw Error('management_denied');
  if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('management_unavailable');
  let res,value;try{
   res=await fetcher('http://127.0.0.1:'+port+'/api/internal/management',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+g.token},body:JSON.stringify({action:name.slice('crown_management_'.length),args}),redirect:'error',signal:AbortSignal.timeout(30000)});
   value=await res.json();
  }catch{throw Error('management_unavailable_check_status_before_retry');}
  if(!res.ok)throw Error(typeof value?.error==='string'&&/^[a-z_]{1,100}$/.test(value.error)?value.error:'management_unavailable');
  return value;
 }
 return {tools,call};
}
