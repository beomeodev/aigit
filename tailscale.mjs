// Tailscale 연결(12-02): 설정 화면에서 클릭으로
//  1) 휴대폰·다른 기기에서 열기: `tailscale serve`로 이 PC의 대화방 화면(127.0.0.1)을 내 tailnet 안에만 연다(공개 인터넷 아님, funnel 아님).
//     접속 주소와 방 주인 열쇠를 QR로 보여 주고, 끄면 serve 설정을 지운다.
//  2) 같은 tailnet의 다른 PC를 SSH로 붙이기: 접속 시험이 되면 설정(machines)에 넣는다.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { HOME, settings } from './settings.mjs'

const PORT = Number(process.env.AGENTTALK_PORT || 48610)
const HTTPS = PORT, HTTP = PORT + 10   // tailnet 쪽 포트(https가 막힌 tailnet이면 http로). PORT+1은 원격 다리가 쓴다
const CANDIDATES = { darwin: ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale'], win32: ['C:\\Program Files\\Tailscale\\tailscale.exe'], linux: ['/usr/bin/tailscale', '/usr/sbin/tailscale', '/usr/local/bin/tailscale'] }

// 맥 Tailscale 앱 실행 파일은 launchd(백그라운드)에서 부르면 GUI를 띄우려다 실패해 빈 출력을 낸다. TAILSCALE_BE_CLI=1이면 명령줄 도구로 동작한다(12-03)
function run(cmd, args, ms = 15000) {
  return new Promise((ok) => {
    let c; try { c = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, TAILSCALE_BE_CLI: '1' } }) } catch (e) { return ok({ code: -1, out: '', err: e.message }) }
    let out = '', err = ''; const t = setTimeout(() => { c.kill(); ok({ code: -1, out, err: err + ' 시간 초과' }) }, ms)
    c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d))
    c.on('error', (e) => { clearTimeout(t); ok({ code: -1, out, err: e.message }) }); c.on('close', (code) => { clearTimeout(t); ok({ code, out, err }) })
  })
}
let CLI
export async function cli() {
  if (CLI !== undefined) return CLI
  if (process.env.TAILSCALE_CLI) return (CLI = process.env.TAILSCALE_CLI)
  for (const c of ['tailscale', ...(CANDIDATES[process.platform] || [])]) if ((c === 'tailscale' || fs.existsSync(c)) && (await run(c, ['version'], 5000)).code === 0) return (CLI = c)
  return (CLI = null)
}
const ts = async (args, ms) => { const c = await cli(); return c ? run(c, args, ms) : { code: -1, out: '', err: 'Tailscale이 설치되어 있지 않습니다' } }
const stateFile = path.join(HOME, 'tailscale.json')   // 켠 serve 주소(서버가 Host 확인에 쓴다)
export const served = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')) } catch { return null } }

export async function status() {
  const c = await cli(); if (!c) return { installed: false }
  const r = await ts(['status', '--json'], 8000); let j; try { j = JSON.parse(r.out) } catch { return { installed: true, running: false, error: (r.err || '').trim().slice(0, 200) } }
  const host = (p) => String(p.DNSName || '').replace(/\.$/, '')
  const mine = new Set(); for (const m of settings().machines) if (m.ssh) { mine.add(m.ssh); const g = await run('ssh', ['-G', m.ssh], 4000); const h = /^hostname (.+)$/m.exec(g.out); if (h) mine.add(h[1].trim()) }   // ssh 별칭(예: mac-one)은 실제 주소로 풀어 비교
  const peers = Object.values(j.Peer || {}).filter((p) => ['macOS', 'linux', 'windows'].includes(p.OS)).map((p) => ({ name: p.HostName, dns: host(p), os: p.OS, online: !!p.Online, added: mine.has(host(p)) || mine.has(p.HostName) || (p.TailscaleIPs || []).some((ip) => mine.has(ip)) }))
  const sv = served()
  return { installed: true, running: j.BackendState === 'Running', state: j.BackendState, self: { name: j.Self?.HostName, dns: host(j.Self || {}) }, serve: sv ? { on: true, url: sv.url } : { on: false }, peers }
}

export async function serveOn() {
  const st = await status(); if (!st.installed) throw new Error('Tailscale이 설치되어 있지 않습니다'); if (!st.running) throw new Error('Tailscale이 꺼져 있습니다. Tailscale 앱에서 먼저 연결해 주세요')
  let r = await ts(['serve', '--bg', `--https=${HTTPS}`, `http://127.0.0.1:${PORT}`], 30000), url = `https://${st.self.dns}:${HTTPS}/`
  if (r.code !== 0) {   // tailnet에 HTTPS 인증서가 꺼져 있으면 http로(tailnet 안 통신은 WireGuard로 암호화된다)
    r = await ts(['serve', '--bg', `--http=${HTTP}`, `http://127.0.0.1:${PORT}`], 30000); url = `http://${st.self.dns}:${HTTP}/`
    if (r.code !== 0) throw new Error(`Tailscale serve를 켜지 못했습니다: ${(r.err || r.out).trim().slice(0, 300)}`)
  }
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 }); fs.writeFileSync(stateFile, JSON.stringify({ url, host: new URL(url).host, at: Date.now() }), { mode: 0o600 })
  return url
}
export async function serveOff() {
  const sv = served()
  for (const a of [`--https=${HTTPS}`, `--http=${HTTP}`]) await ts(['serve', a, 'off'], 15000)   // 우리가 연 포트만 끈다(다른 serve 설정은 그대로)
  try { fs.unlinkSync(stateFile) } catch {}
  return !!sv
}

// 휴대폰에서 찍을 QR: 접속 주소#방 주인 열쇠(이 열쇠가 있어야 방을 볼 수 있다)
export function qrSvg(text) {
  const qrcode = createRequire(import.meta.url)('./vendor/qrcode-generator/qrcode.cjs')
  const q = qrcode(0, 'M'); q.addData(text); q.make()
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true })
}

// 같은 tailnet의 PC를 SSH로 붙인다: 접속 시험(BatchMode, 비밀번호 묻지 않음)이 되면 설정에 넣는다
export async function addPeer(dns, label) {
  if (!/^[a-z0-9.-]+$/i.test(dns || '')) throw new Error('기기 주소가 올바르지 않습니다')
  const t = await run('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', dns, 'echo ok'], 15000)
  if (t.code !== 0 || !/ok/.test(t.out)) throw new Error(`SSH로 들어가지 못했습니다. 그 PC에서 원격 로그인(SSH)을 켜고, 이 PC의 SSH 키를 등록해 주세요. (${(t.err || '').trim().split('\n').pop().slice(0, 160)})`)
  const f = path.join(HOME, 'config.json'); let c = {}
  try { c = JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { if (fs.existsSync(f)) throw new Error('설정 파일을 읽지 못해 건드리지 않았습니다') }
  c.machines = Array.isArray(c.machines) ? c.machines : []
  if (c.machines.some((m) => m.ssh === dns)) return null
  const id = (String(dns.split('.')[0]).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'pc').slice(0, 24)
  const m = { id: c.machines.some((x) => x.id === id) ? `${id}-${c.machines.length + 1}` : id, label: label || dns.split('.')[0], ssh: dns }
  c.machines.push(m); fs.mkdirSync(HOME, { recursive: true, mode: 0o700 })
  fs.writeFileSync(f + '.tmp', JSON.stringify(c, null, 2), { mode: 0o600 }); fs.renameSync(f + '.tmp', f)
  return m
}

// 웹 연결(12-02): 피클 같은 클라우드 에이전트가 들어올 공개 https 주소. Tailscale Funnel로 「손님 화면 포트」만 공개한다(방 주인 화면·API 포트는 공개하지 않음)
const FUNNEL = 443, OLD_FUNNEL = 8443   // 443: ChatGPT 플러그인은 포트 번호가 붙은 주소(:8443)로는 요청을 보내지 않았다(12-03 확인). 옛 판이 연 8443은 피클에 저장된 주소가 끊기지 않게 켜 둔 채 두고, 끄기 때만 함께 닫는다
export async function funnelState() {
  const st = await status(); if (!st.installed) return { available: false, why: 'Tailscale이 설치되어 있지 않습니다' }
  if (!st.running) return { available: false, why: 'Tailscale이 꺼져 있습니다' }
  const j = JSON.parse((await ts(['status', '--json'], 8000)).out || '{}'), caps = JSON.stringify(j.Self?.Capabilities || j.Self?.CapMap || {})
  return /funnel/.test(caps) ? { available: true, url: `https://${st.self.dns}/` } : { available: false, why: 'Tailscale 관리 화면에서 이 기기의 Funnel을 허용해 주세요(Access controls → nodeAttrs "funnel")' }
}
// Inspect the official ServeConfig JSON before changing shared HTTPS ports.
// Only an empty port or our exact single public loopback guest handler is safe.
// Unknown schema, mixed paths, foreground sessions, private routes and other targets
// must never be replaced or disabled by this application's web settings.
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v)
export function guestPortState(config, publicPort, localPort) {
  if(config===null)return 'free'
  if(!record(config)||Object.keys(config).some(k=>!['TCP','Web','AllowFunnel','Foreground','Services','ETag'].includes(k)))return 'unknown'
  for(const k of ['TCP','Web','AllowFunnel','Foreground','Services'])if(config[k]!=null&&!record(config[k]))return 'unknown'
  if(Object.keys(config.Services||{}).length)return 'unknown'
  for(const foreground of Object.values(config.Foreground||{})){
    const state=guestPortState(foreground,publicPort,localPort)
    if(state!=='free')return state==='unknown'?'unknown':'occupied'
  }
  const tcp=config.TCP?.[String(publicPort)], suffix=':'+publicPort
  const web=Object.entries(config.Web||{}).filter(([host])=>host.endsWith(suffix))
  const flags=Object.entries(config.AllowFunnel||{}).filter(([host])=>host.endsWith(suffix))
  if(!tcp&&!web.length&&!flags.length)return 'free'
  if(!record(tcp)||tcp.HTTPS!==true||Object.keys(tcp).some(k=>k!=='HTTPS')||web.length!==1||flags.length!==1||flags[0][0]!==web[0][0]||flags[0][1]!==true)return 'occupied'
  const handlers=web[0][1]?.Handlers, root=handlers?.['/']
  if(!record(handlers)||Object.keys(handlers).length!==1||!record(root)||Object.keys(root).length!==1)return 'occupied'
  return ['http://127.0.0.1:'+localPort,'http://127.0.0.1:'+localPort+'/'].includes(root.Proxy)?'guest':'occupied'
}
async function serveConfig(){
  const r=await ts(['serve','status','--json'],8000)
  if(r.code!==0)throw new Error('Tailscale 경로를 확인하지 못했습니다. 설정을 변경하지 않았습니다.')
  try{return JSON.parse(r.out)}catch{throw new Error('Tailscale 경로 형식을 확인하지 못했습니다. 설정을 변경하지 않았습니다.')}
}
export async function funnelCheck(localPort=PORT+20){
  if(localPort!==PORT+20)throw new Error('게스트 전용 포트만 허용됩니다.')
  const c=await serveConfig()
  return {https443:guestPortState(c,FUNNEL,localPort),https8443:guestPortState(c,OLD_FUNNEL,localPort)}
}
export async function funnelOn(localPort) {
  if(localPort!==PORT+20)throw new Error('게스트 전용 포트만 공개할 수 있습니다.')
  const f = await funnelState(); if (!f.available) throw new Error(f.why)
  const pre=await funnelCheck(localPort)
  if(pre.https443==='guest')return f.url
  if(pre.https443!=='free')throw new Error('HTTPS 443에 다른 연결이 있거나 설정을 확인할 수 없습니다. 기존 연결을 보호하기 위해 공개하지 않았습니다. tailscale serve status를 확인하세요.')
  const r = await ts(['funnel', '--bg', `--https=${FUNNEL}`, `http://127.0.0.1:${localPort}`], 30000)
  if (r.code !== 0) throw new Error(`공개 주소를 열지 못했습니다: ${(r.err || r.out).trim().slice(0, 300)}`)
  return f.url
}
export async function funnelOff() {
  for(const p of [FUNNEL,OLD_FUNNEL]){
    const state=guestPortState(await serveConfig(),p,PORT+20)
    if(state==='unknown')throw new Error('Tailscale 포트 설정을 확인하지 못했습니다. 기존 연결은 건드리지 않았습니다.')
    if(state!=='guest')continue
    const r=await ts(['funnel',`--https=${p}`,'off'],15000)
    if(r.code!==0)throw new Error('게스트 공개 경로 해제 실패. Tailscale 상태를 직접 확인해 주세요.')
  }
}
