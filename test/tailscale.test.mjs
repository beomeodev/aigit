// Tailscale(12-02): 가짜 tailscale 명령으로 상태 읽기·serve 켜기(https 실패 시 http)·끄기·QR을 시험한다. 진짜 tailnet은 건드리지 않는다
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aigit-ts-')), log = path.join(dir, 'calls.log')
const fake = path.join(dir, 'tailscale')
fs.writeFileSync(fake, `#!/bin/sh
echo "$*" >> "${log}"
case "$1" in
  version) echo 1.0;;
  status) echo '{"BackendState":"Running","Self":{"HostName":"me","DNSName":"me.tail.ts.net.","Capabilities":["funnel"]},"Peer":{"a":{"HostName":"box","DNSName":"box.tail.ts.net.","OS":"linux","Online":true,"TailscaleIPs":["100.1.1.1"]},"b":{"HostName":"phone","DNSName":"phone.tail.ts.net.","OS":"iOS","Online":true}}}';;
  serve) case "$*" in "serve status --json") if [ -n "$TS_CONFIG" ]; then printf '%s\n' "$TS_CONFIG"; else echo '{}'; fi;; *--https=*http://*) [ -n "$FAIL_HTTPS" ] && { echo "certs off" >&2; exit 1; }; exit 0;; *) exit 0;; esac;;
  funnel) exit 0;;
esac
`, { mode: 0o755 })
process.env.TAILSCALE_CLI = fake
process.env.AGENTTALK_HOME = path.join(dir, 'home')
const T = await import('../tailscale.mjs')

test('상태: 이 기기·PC만 목록(휴대폰 제외), serve 꺼짐', async () => {
  const s = await T.status()
  assert.equal(s.running, true); assert.equal(s.self.dns, 'me.tail.ts.net'); assert.equal(s.serve.on, false)
  assert.deepEqual(s.peers.map((p) => p.name), ['box'])
})
test('휴대폰에서 열기: https로 켜고, 끄면 우리 포트만 끔', async () => {
  const url = await T.serveOn(); assert.equal(url, 'https://me.tail.ts.net:48610/')
  assert.equal(T.served().host, 'me.tail.ts.net:48610'); assert.equal((await T.status()).serve.on, true)
  await T.serveOff(); assert.equal(T.served(), null)
  const calls = fs.readFileSync(log, 'utf8'); assert.match(calls, /serve --https=48610 off/); assert.doesNotMatch(calls, /serve reset/)
})
test('tailnet에 https가 꺼져 있으면 http로', async () => {
  process.env.FAIL_HTTPS = '1'; try { assert.equal(await T.serveOn(), 'http://me.tail.ts.net:48620/') } finally { delete process.env.FAIL_HTTPS; await T.serveOff() }
})
test('QR은 svg', () => { assert.match(T.qrSvg('https://me.tail.ts.net:48610/#abc'), /^<svg/) })

const guest=(p=443,target=48630)=>({TCP:{[p]:{HTTPS:true}},Web:{['me.tail.ts.net:'+p]:{Handlers:{'/':{Proxy:'http://127.0.0.1:'+target}}}},AllowFunnel:{['me.tail.ts.net:'+p]:true}})
const privateChess={TCP:{443:{HTTPS:true}},Web:{'me.tail.ts.net:443':{Handlers:{'/':{Proxy:'http://127.0.0.1:4317'}}}}}
test('guest Funnel preflight refuses existing private, mixed, foreground or unknown routes',()=>{
  assert.equal(T.guestPortState({},443,48630),'free')
  assert.equal(T.guestPortState(guest(),443,48630),'guest')
  assert.equal(T.guestPortState(privateChess,443,48630),'occupied')
  const mixed=guest();mixed.Web['me.tail.ts.net:443'].Handlers['/chess']={Proxy:'http://127.0.0.1:4317'}
  assert.equal(T.guestPortState(mixed,443,48630),'occupied')
  assert.equal(T.guestPortState({Foreground:{session:guest()}},443,48630),'occupied')
  assert.equal(T.guestPortState({unexpected:{}},443,48630),'unknown')
  assert.equal(T.guestPortState(guest(9443,4317),443,48630),'free')
})
test('guest Funnel on and off never change another service or owner port',async()=>{
  const lines=()=>fs.readFileSync(log,'utf8').split('\n')
  try{
    process.env.TS_CONFIG=JSON.stringify(privateChess);let before=lines().length
    await assert.rejects(T.funnelOn(48630),/443/)
    assert.ok(!lines().slice(before-1).some(l=>l.startsWith('funnel --bg')))
    await assert.rejects(T.funnelOn(48610),/게스트 전용/)
    process.env.TS_CONFIG=JSON.stringify(guest(9443,4317))
    assert.equal(await T.funnelOn(48630),'https://me.tail.ts.net/')
    const combined=guest();combined.TCP[8443]={HTTPS:true};combined.Web['me.tail.ts.net:8443']={Handlers:{'/':{Proxy:'http://127.0.0.1:4317'}}};combined.AllowFunnel['me.tail.ts.net:8443']=true
    process.env.TS_CONFIG=JSON.stringify(combined);before=lines().length;await T.funnelOff()
    const after=lines().slice(before-1)
    assert.ok(after.includes('funnel --https=443 off'));assert.ok(!after.includes('funnel --https=8443 off'))
  }finally{delete process.env.TS_CONFIG}
})
