// Dedicated, opt-in local controller credential. Never read or forward the AIGIT owner/plugin token.
import fs from 'node:fs'
import path from 'node:path'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {HOME} from './settings.mjs'
export const CONTROLLER_FILE=path.join(HOME,'crown-controller.json')
const MODES=['plan','dispatch']
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s)
export function readController(file=CONTROLLER_FILE) {
  try {
    const st=fs.lstatSync(file)
    if(!st.isFile()||process.platform!=='win32'&&(st.mode&0o077)!==0)return null
    const c=JSON.parse(fs.readFileSync(file,'utf8'))
    return c&&c.version===1&&hex(c.id,24)&&hex(c.token,64)&&MODES.includes(c.mode)?{version:1,id:c.id,token:c.token,mode:c.mode}:null
  } catch {return null}
}
export function authenticateController(token,file=CONTROLLER_FILE) {
  const c=readController(file)
  return c&&hex(token,64)&&timingSafeEqual(Buffer.from(token),Buffer.from(c.token))?c:null
}
function write(file,c) {
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp'
  try{fs.writeFileSync(tmp,JSON.stringify(c,null,2),{flag:'wx',mode:0o600});fs.renameSync(tmp,file)}
  finally{fs.rmSync(tmp,{force:true})}
}
export function controllerCommand(args,file=CONTROLLER_FILE) {
  const [action,...rest]=args
  if(action==='status'&&!rest.length){const c=readController(file);return c?{enabled:true,mode:c.mode}:{enabled:false}}
  if(action==='disable'&&!rest.length){fs.rmSync(file,{force:true});return {enabled:false}}
  if(action==='enable'&&rest.length<=1&&MODES.includes(rest[0]||'plan')){
    const mode=rest[0]||'plan',old=readController(file)
    if(fs.existsSync(file)&&!old)throw Error('CROWN 총괄 설정을 확인하세요. 손상된 인증 파일을 자동 덮어쓰지 않습니다.')
    // Preserve the logical controller scope when changing its mode; rotate its token so old stdio sessions lose access.
    if(!old||old.mode!==mode)write(file,{version:1,id:old?.id||randomBytes(12).toString('hex'),token:randomBytes(32).toString('hex'),mode})
    return {enabled:true,mode,restartClient:!old||old.mode!==mode}
  }
  throw Error('crown controller status | enable [plan|dispatch] | disable')
}
