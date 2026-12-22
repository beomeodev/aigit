#!/usr/bin/env node
// AIGIT owner-side Telegram bridge. Official Bot API long polling; no public listener.
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { HOME } from './settings.mjs'
import { called } from './room.mjs'
import { formatConnections } from './connection-health.mjs'

const PORT = Number(process.env.AGENTTALK_PORT || 48610)
const CONF = path.join(HOME, 'telegram.json'), STATE = path.join(HOME, 'telegram-state.json')
const PID = path.join(HOME, 'telegram-bridge.pid')
const MAX_PEERS = 100, MAX_WATCH = 30, MAX_TEXT = 6000
const wait = ms => new Promise(r => setTimeout(r, ms))
const safeID = id => Number.isSafeInteger(id) && id > 0
const roomID = id => typeof id === 'string' && /^[a-f0-9]{8}$/i.test(id)
const validToken = token => typeof token === 'string' && /^\d+:[A-Za-z0-9_-]{20,}$/.test(token)
const clean = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()
const short = (value, limit = 120) => clean(value).slice(0, limit)
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const temp = file + '.' + randomBytes(8).toString('hex') + '.tmp'
  try { fs.writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' }); fs.renameSync(temp, file) }
  finally { fs.rmSync(temp, { force: true }) }
}
export function readTelegramConfig(file = CONF) {
  try {
    const c = read(file)
    if (validToken(c.token) && safeID(c.userId) && safeID(c.botId) && c.chatId === c.userId && Number.isSafeInteger(c.offset) && c.offset >= 0) return c
  } catch {}
  return null
}
export const telegramReady = () => !!readTelegramConfig()
const emptyState = c => ({ botId: c.botId, userId: c.userId, offset: c.offset || 0, current: null, watch: {}, peers: [] })
function readState(c, file = STATE) {
  if (!fs.existsSync(file)) return emptyState(c)
  const s = read(file)
  // Fail closed: don't replay old messages if a saved state is damaged.
  if (s.botId !== c.botId || s.userId !== c.userId || !Number.isSafeInteger(s.offset) || s.offset < c.offset ||
    !s.watch || typeof s.watch !== 'object' || Array.isArray(s.watch) ||
    Object.entries(s.watch).some(([k,v]) => !roomID(k) || !Number.isSafeInteger(v) || v < 0) ||
    Object.keys(s.watch).length > MAX_WATCH ||
    (s.current !== null && (!roomID(s.current) || !Object.hasOwn(s.watch,s.current))) || !Array.isArray(s.peers)) {
    throw new Error('Telegram 상태 파일이 잘못되었거나 다른 봇의 상태입니다. 임의 재전송을 막기 위해 중지합니다.')
  }
  return s
}
function lock(file = PID) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  for (let attempt=0; attempt<2; attempt++) {
    try {
      const fd=fs.openSync(file,'wx',0o600); fs.writeFileSync(fd,String(process.pid)); fs.closeSync(fd)
      return () => { try { if (fs.readFileSync(file,'utf8') === String(process.pid)) fs.unlinkSync(file) } catch {} }
    } catch(e) {
      if (e.code !== 'EEXIST') throw e
      const pid = Number(fs.readFileSync(file,'utf8'))
      if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Telegram 잠금 파일을 확인해 주세요. 중복 실행을 방지합니다.')
      try { process.kill(pid,0); throw new Error('Telegram 브리지가 이미 실행 중입니다.') } catch(err) { if (err.code !== 'ESRCH') throw err }
      fs.unlinkSync(file)
    }
  }
  throw new Error('Telegram 잠금을 얻지 못했습니다.')
}
class BotError extends Error {
  constructor(method, status, retry=0) { super('Telegram ' + method + ' 실패 (HTTP ' + status + ')'); this.status = status; this.retry = retry }
}
// Do not log exception URLs (they may contain the bot token) or remote error contents.
export function botClient(token, fetcher = fetch) {
  if (!validToken(token)) throw new Error('유효한 Telegram 봇 토큰이 필요합니다.')
  return async (method, body = {}, timeout = 15000) => {
    if (!['getMe','getWebhookInfo','getUpdates','sendMessage'].includes(method)) throw new Error('허용되지 않은 Telegram API')
    let res, data
    try {
      res = await fetcher('https://api.telegram.org/bot' + token + '/' + method, {
        method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body),
        signal:AbortSignal.timeout(timeout), redirect:'error'
      })
      data = await res.json()
    } catch { throw new BotError(method, 'network') }
    if (!res.ok || data.ok !== true) throw new BotError(method, data.error_code || res.status, Number(data.parameters?.retry_after) || 0)
    return data.result
  }
}
export function localApi(fetcher = fetch, tokenFile = path.join(HOME,'owner.token')) {
  return async (method, endpoint, body) => {
    // A closed allowlist, so no Telegram message can invoke configuration, payment, approval, file or arbitrary endpoints.
    if (!((method === 'GET' && /^(hello|rooms|connection-health|crown-usage|peers\?v=2|rooms\/[a-f0-9]{8}\?peek=1)$/.test(endpoint)) ||
      (method === 'POST' && /^(rooms|rooms\/[a-f0-9]{8}\/tell|rooms\/[a-f0-9]{8}\/add)$/.test(endpoint)))) throw new Error('허용되지 않은 AIGIT API')
    const token = fs.readFileSync(tokenFile,'utf8').trim()
    if (!token) throw new Error('AIGIT 소유자 인증 파일이 없습니다.')
    let res, data
    try {
      res = await fetcher('http://127.0.0.1:' + PORT + '/api/' + endpoint, {
        method, headers:{'x-agenttalk':token,'content-type':'application/json'},
        body:body === undefined ? undefined : JSON.stringify(body), signal:AbortSignal.timeout(90000), redirect:'error'
      })
      data = await res.json()
    } catch { throw new Error('AIGIT 연결 또는 응답 확인 실패. 자동 재전송하지 않습니다.') }
    if (!res.ok) {
      // The owner's own local API may return room titles; do not forward arbitrary backend error content.
      const hints = {'보관했거나 없는 세션입니다':'초대 목록이 바뀌었습니다. /connections 와 /agents 를 다시 확인하세요.','Gemini Agent는 한 대화방에서만 연결할 수 있습니다. 기존 방에서 내보내거나 닫아 주세요.':'Gemini Agent는 하나의 방에서만 연결됩니다. /connections 에서 기존 방을 확인하세요.'}
      const hint = [400,409].includes(res.status)&&typeof data?.error==='string'&&Object.hasOwn(hints,data.error)?hints[data.error]:null
      const err = new Error('AIGIT 요청 실패 (HTTP ' + res.status + '). '+(hint||'웹 화면에서 상태를 확인해 주세요.'))
      err.status = res.status; throw err
    }
    return data
  }
}
export function isPrivateOwner(message, c) {
  return message?.chat?.type === 'private' && message.chat.id === c.chatId &&
    message.from?.id === c.userId && message.from.is_bot === false &&
    !message.forward_origin && !message.is_automatic_forward && !message.via_bot && !message.sender_chat
}
export function splitText(text, max = 3600) {
  const parts=[]; let part=''
  for (const character of String(text)) {
    if (part.length+character.length > max) { parts.push(part); part='' }
    part+=character
  }
  if (part) parts.push(part)
  return parts
}
const title = r => short(r.title || r.topic || r.id, 80)
const lastN = r => (r.messages || []).reduce((max,m)=>Number.isSafeInteger(m.n)?Math.max(max,m.n):max,0)
const participants = r => (r.people || []).filter(p=>['joined','invited'].includes(p.state))
export function messageText(r,m) {
  const label='['+title(r)+' · '+short(m.kind==='owner'?'나 (AIGIT)':m.from,80)+' #'+m.n+']\n'
  // Never forward card fields, login URLs, passwords, tokens or approval buttons.
  if (m.kind === 'card') return label+'서비스 확인 요청이 도착했습니다. 민감한 카드 내용 및 승인 버튼은 AIGIT 원래 화면에서 확인하세요.'
  if (!['talk','owner','note'].includes(m.kind)) return null
  // Omit embedded media links and request/approval buttons. Text responses are not automatically secret-free.
  const body=String(m.text || '').replace(/(?:https?:\/\/[^\s<>]*[?&#](?:k|token|code|password|key)=[^\s<>]+)/gi,'[인증 링크 숨김]')
  return body ? label+body : null
}
// Never infer a fresh quota from an elapsed reset or an absent provider value.
export function formatUsage(agents) {
  const time=v=>Number.isSafeInteger(v)&&v>0?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'미확인'
  const states={unknown:'미확인',stale:'관측 만료',known:'확인됨',exhausted:'한도 소진'}
  const lines=['CROWN 사용 한도 (기록된 관측값 · 실시간 조회 아님)']
  for(const a of agents.slice(0,20)){
    const q=a.quota||{}, status=Object.hasOwn(states,q.state)?states[q.state]:'미확인'
    lines.push(short(a.name,60)+': '+(q.state==='known'&&Number.isFinite(q.remaining)?q.remaining+'% 잔여':status))
    for(const w of (q.windows||[]).slice(0,10)){
      lines.push('  '+short(w.label,80)+' · '+w.remaining+'% 잔여'+(w.fresh?'':' (만료)')+' · '+(w.source==='codex-rpc'?'Codex 공식 조회':'수동 관측')+' · 관측 '+time(w.observedAt)+' · 초기화 '+time(w.resetAt))
    }
  }
  lines.push('미확인·만료 값은 추정하지 않습니다.')
  return lines.join('\n')
}
const HELP = `AIGIT 개인 관제봇 (텍스트 MVP)
/rooms — 대화방 목록
/agents — 초대 가능한 에이전트 목록
/connections — Gemini·Antigravity·뮤즈·Dots 연결 진단
/usage — 기록된 사용 한도 (조회 시각·만료 여부)
/new 1,2 방 이름 — 새 방 만들기
/use 방ID — 선택 및 앞으로의 글 구독
/add 1,2 — 현재 방에 에이전트 추가
/current — 현재 방 및 참가자
/mute 방ID — 구독 해제 (방은 유지)
/status — 서버 및 구독 상태
/help — 도움말
일반 메시지는 현재 방에 소유자 글로 전달됩니다. 여러 참가자가 있으면 @에이전트 또는 @all로 명시하세요.
이전 대화는 자동 전송하지 않습니다. 카드·로그인·결제·삭제 승인은 원래 화면에서 처리합니다.`

export function createController({config, state, save, api, bot, pace=wait}) {
  let lastSend=0, sending=Promise.resolve()
  const send = text => {
    // Serialize all Telegram output from command processing and room polling.
    const task=sending.then(async()=>{
      for(const chunk of splitText(text)) {
        const delay=1100-(Date.now()-lastSend); if(delay>0) await pace(delay)
        try { await bot('sendMessage',{chat_id:config.chatId,text:chunk,link_preview_options:{is_disabled:true}}) }
        catch(e) {
          if(e.status!==429 || !Number.isFinite(e.retry) || e.retry<=0 || e.retry>60) throw e
          await pace(e.retry*1000+100)
          await bot('sendMessage',{chat_id:config.chatId,text:chunk,link_preview_options:{is_disabled:true}})
        }
        lastSend=Date.now()
      }
    })
    sending=task.catch(()=>{})
    return task
  }
  const room = async id => {
    if (!roomID(id)) throw new Error('정확한 방 ID를 입력해 주세요. /rooms')
    const r=await api('GET','rooms/'+id+'?peek=1')
    if(r.id!==id || r.kind!=='chat' || r.archived || r.status==='done') throw new Error('진행 중인 에이전트 대화방만 연결할 수 있습니다.')
    return r
  }
  const current = async()=> {
    if(!state.current || !Object.hasOwn(state.watch,state.current)) throw new Error('먼저 /rooms → /use 방ID 또는 /new 로 방을 선택하세요.')
    return room(state.current)
  }
  function watch(r) {
    if (!Object.hasOwn(state.watch,r.id)) {
      if (Object.keys(state.watch).length >= MAX_WATCH) throw new Error('구독 한도입니다. /mute 로 기존 방을 해제하세요.')
      state.watch[r.id]=lastN(r) // never backfill private history
    }
    state.current=r.id;save()
  }
  function selected(spec) {
    if (!/^\d+(,\d+){0,9}$/.test(spec)) throw new Error('/agents 후 번호를 쉼표로 연결해 주세요.')
    const indexes=[...new Set(spec.split(',').map(Number))]
    if (indexes.some(i=>i<1 || i>state.peers.length)) throw new Error('에이전트 번호 범위가 올바르지 않습니다. /agents')
    const selected=indexes.map(i=>state.peers[i-1])
    if (selected.some(p=>!p || typeof p.machine!=='string' || typeof p.key!=='string' || !p.key || p.machine==='tool')) throw new Error('에이전트 목록을 다시 조회해 주세요.')
    return selected.map(({machine,key})=>({machine,key}))
  }
  async function command(text) {
    const match=/^(\/\w+)(?:\s+([\s\S]*))?$/.exec(text)
    if (!match) throw new Error('지원하지 않는 명령입니다. /help')
    const [,cmd,args0]=match, args=(args0||'').trim()
    switch(cmd) {
      case '/start':case '/help': return send(HELP)
      case '/rooms': {
        const list=(await api('GET','rooms')).rooms||[]
        const lines=list.filter(r=>!r.archived&&r.status!=='done').map(r=>r.id+' · '+title(r)+(state.current===r.id?' [선택]':Object.hasOwn(state.watch,r.id)?' [구독]':''))
        return send(lines.length?'대화방 목록\n'+lines.join('\n')+'\n/use 방ID':'열려 있는 방이 없습니다. /agents → /new')
      }
      case '/agents': {
        const list=(await api('GET','peers?v=2')).machines||[]
        state.peers=list.flatMap(m=>(m.sessions||[]).filter(s=>typeof(s.machine||m.id)==='string'&&typeof s.key==='string'&&s.key&&(s.machine||m.id)!=='tool').map(s=>({machine:s.machine||m.id,key:s.key,name:short(s.name),status:(s.machine||m.id)==='web'?'웹/MCP 손님':short(s.status,35)}))).slice(0,MAX_PEERS)
        save()
        return send(state.peers.length?'초대 가능 목록\n'+state.peers.map((p,i)=>(i+1)+'. '+p.name+' ('+p.status+')').join('\n')+'\n/new 번호 방 이름 또는 /add 번호\n목록에 없는 에이전트는 /connections':'초대 가능한 에이전트가 없습니다. /connections 로 연결 상태를 확인하세요.')
      }
      case '/usage': {
        const {agents=[]}=await api('GET','crown-usage')
        return send(formatUsage(agents))
      }
      case '/connections': return send(formatConnections(await api('GET','connection-health')))
      case '/new': {
        const m=/^(\d+(?:,\d+){0,9})(?:\s+(.+))?$/.exec(args)
        if (!m) throw new Error('/agents 후 /new 1,2 방 이름')
        if(Object.keys(state.watch).length>=MAX_WATCH) throw new Error('구독 한도입니다. /mute 로 기존 방을 해제하세요.')
        const r=await api('POST','rooms',{kind:'chat',title:short(m[2],200)||undefined,who:selected(m[1])})
        if(!roomID(r.id)||r.kind!=='chat') throw new Error('대화방 생성 상태를 웹에서 확인하세요.')
        watch(r);return send('새 대화방 '+title(r)+' ('+r.id+') 선택됨. 다음 메시지는 이 방으로 전달됩니다. 이전 방으로 돌아가려면 /rooms → /use 방ID')
      }
      case '/use': {
        const r=await room(args);watch(r);return send('선택: '+title(r)+' ('+r.id+')\n'+participants(r).map(p=>'@'+short(p.name.split(' - ')[0])).join(' · ')+'\n이제부터 새 글을 전달합니다.')
      }
      case '/add': {
        const r=await current();await api('POST','rooms/'+r.id+'/add',{who:selected(args)})
        return send('참가자 추가 요청이 완료되었습니다. /current 로 확인하세요.')
      }
      case '/current': {
        const r=await current();return send(title(r)+' ('+r.id+')\n'+participants(r).map(p=>'@'+short(p.name.split(' - ')[0])+' · '+p.state).join('\n'))
      }
      case '/mute': {
        const id=args||state.current
        if(!roomID(id)||!Object.hasOwn(state.watch,id)) throw new Error('구독 중인 방 ID를 입력하세요.')
        delete state.watch[id];if(state.current===id) state.current=null;save()
        return send('구독을 해제했습니다. 아지트 방은 유지됩니다.')
      }
      case '/status': {
        const h=await api('GET','hello');return send('AIGIT 서버: '+(h.app==='agenttalk'?'켜짐':'확인 불가')+'\nTelegram 구독 방: '+Object.keys(state.watch).length+'개\n현재 방: '+(state.current||'없음'))
      }
      default: throw new Error('지원하지 않는 명령입니다. /help')
    }
  }
  async function handle(update) {
    if(!Number.isSafeInteger(update?.update_id)||update.update_id<state.offset) return
    // Commit the update before any side effect. A crash may drop a request, but never replay an uncertain owner instruction.
    state.offset=update.update_id+1; save()
    const m=update.message
    if(!isPrivateOwner(m,config)) return
    if(typeof m.text!=='string'||!m.text.trim()) return send('현재 텍스트만 지원합니다. 파일·이미지·음성은 후속 버전에서 지원할 예정입니다.')
    const text=m.text.trim()
    try {
      if(text.startsWith('/')) return await command(text)
      if(text.length>MAX_TEXT) throw new Error('6,000자 이내로 나눠 주세요.')
      const r=await current(), people=participants(r), ids=called(r,text)
      if (!people.length) throw new Error('대화방에 활성 참가자가 없습니다.')
      if ((people.length>1 || text.startsWith('@')) && ids.length===0) {
        const names=people.map(p=>'@'+short(p.name.split(' - ')[0],45)).slice(0,5).join(', ')
        throw new Error('현재 방 '+title(r)+' ('+r.id+')의 응답자: '+names+'. 응답자를 명시하세요. 다른 방의 에이전트는 /rooms → /use 방ID. 지시는 전달되지 않았습니다.')
      }
      // Only this verified owner's private chat can cause an owner-type message.
      await api('POST','rooms/'+r.id+'/tell',{text})
    } catch(e) {
      // No raw stack or Telegram auth URL. In particular don't retry ambiguous AIGIT POSTs.
      const msg=e instanceof BotError?'Telegram 전송 실패 (다시 상태를 확인해 주세요).':short(e.message,250)
      await send('처리하지 못했습니다: '+msg).catch(()=>{})
    }
  }
  async function relay() {
    for(const id of Object.keys(state.watch)) {
      if(!Object.hasOwn(state.watch,id)) continue
      let r
      try { r=await room(id) } catch(e) {
        if(e.status===404) { delete state.watch[id];if(state.current===id)state.current=null;save();await send('삭제된 방의 구독을 해제했습니다: '+id) }
        continue
      }
      const messages=(r.messages||[]).filter(m=>Number.isSafeInteger(m.n)&&m.n>state.watch[id]).sort((a,b)=>a.n-b.n).slice(0,15)
      for(const m of messages) {
        if(!Object.hasOwn(state.watch,id)) break
        const text=messageText(r,m)
        if(text) await send(text) // at-least-once delivery; rare duplicated delivery after crash, no duplicate agent execution
        if(Object.hasOwn(state.watch,id)) { state.watch[id]=m.n;save() }
      }
    }
  }
  return {handle,relay,send}
}

export async function pairBot(token,{call=botClient(token),output=console.log,now=Date.now,timeout=300000}={}) {
  const me=await call('getMe'), hook=await call('getWebhookInfo')
  if(!safeID(me?.id)||!me.is_bot) throw new Error('개인용 Telegram 봇을 확인하지 못했습니다.')
  if(hook?.url) throw new Error('기존 웹훅이 설정된 봇입니다. 전용 새 봇을 사용해 주세요. 웹훅을 변경하지 않았습니다.')
  const code=randomBytes(12).toString('base64url'), deadline=now()+timeout
  // Start from current queue without granting authority to old messages; the unpredictable code is required.
  output('Telegram에서 @'+short(me.username)+' 봇을 열고 아래 문장을 5분 안에 보내세요 (본인만):\n/pair '+code)
  let offset=0
  while(now()<deadline) {
    const updates=await call('getUpdates',{offset,timeout:15,allowed_updates:['message'],limit:100},25000)
    for(const u of updates) {
      if(!Number.isSafeInteger(u.update_id)||u.update_id<offset) continue
      offset=u.update_id+1
      const m=u.message, uid=m?.from?.id
      if(safeID(uid)&&isPrivateOwner(m,{chatId:uid,userId:uid})&&same(m.text,'/pair '+code)) {
        return {token,botId:me.id,userId:uid,chatId:uid,offset}
      }
    }
  }
  throw new Error('연결 코드가 만료되었습니다. 다시 실행하세요.')
}
async function main(args) {
  if(args[0]==='status') { console.log(telegramReady()?'Telegram 연결 설정 완료':'Telegram 연결 설정 없음');return }
  if(args[0]==='pair') {
    const release=lock()
    try {
      if(fs.existsSync(CONF)||fs.existsSync(STATE)) throw new Error('기존 Telegram 설정이 있습니다. 중복 페어링을 막았습니다. 재연결은 문서를 참고하세요.')
      if(process.stdin.isTTY) throw new Error('토큰을 터미널 인수나 직접 타이핑으로 받지 않습니다. 문서의 숨김 입력 명령을 사용하세요.')
      let token='';for await(const chunk of process.stdin){token+=chunk;if(token.length>512)throw new Error('토큰 형식 오류.')}
      token=token.trim();const c=await pairBot(token)
      write(CONF,c)
      console.log('Telegram 페어링 성공. 이제 node aigit.mjs connect telegram 을 실행하세요.')
    } finally { release() }
    return
  }
  if(args[0]!=='run') { console.log('사용법: telegram-bridge.mjs pair | run | status (docs/telegram.md)');return }
  const config=readTelegramConfig()
  if(!config)throw new Error('Telegram 페어링이 필요합니다. docs/telegram.md')
  const release=lock(); let stopping=false
  const stop=()=>{stopping=true}
  process.once('SIGTERM',stop);process.once('SIGINT',stop)
  try {
    const bot=botClient(config.token), state=readState(config)
    const save=()=>write(STATE,state), ctrl=createController({config,state,save,api:localApi(),bot})
    const me=await bot('getMe'), hook=await bot('getWebhookInfo')
    if(me.id!==config.botId||hook?.url) throw new Error('봇 계정 또는 웹훅 설정이 변경되었습니다. 중지합니다.')
    save()
    console.log('Telegram 브리지 시작 (개인 채팅만, 지정된 방만 중계)')
    const poll=async()=>{
      while(!stopping) {
        try {
          const updates=await bot('getUpdates',{offset:state.offset,timeout:20,allowed_updates:['message'],limit:25},30000)
          for(const u of updates){if(stopping)break;await ctrl.handle(u)}
        } catch(e) {
          if(e.status===409||e.status===401){console.error('Telegram 인증 또는 중복 연결 오류. 중지합니다.');stopping=true;break}
          console.error('Telegram 업데이트 조회 실패. 잠시 후 다시 확인합니다.')
          await wait(Math.min(60000,Math.max(5000,(e.retry||0)*1000)))
        }
      }
    }
    const relay=async()=>{
      while(!stopping) {
        try{await ctrl.relay()}catch{console.error('Telegram 중계 실패. 다음 번에 다시 확인합니다.')}
        if(!stopping)await wait(2500)
      }
    }
    await Promise.all([poll(),relay()])
  } finally {release();process.removeListener('SIGTERM',stop);process.removeListener('SIGINT',stop)}
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(e=>{console.error(short(e.message,350));process.exitCode=1})
