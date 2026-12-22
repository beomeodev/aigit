// Consumer Gemini Agent, not the Gemini CLI. All personal configuration lives outside the repository.
import fs from 'node:fs'
import path from 'node:path'
import { HOME } from './settings.mjs'

export const GEMINI_AGENT = 'gemini-agent'
export const GEMINI_AGENT_NAME = 'Gemini Agent'
export const DEFAULT_AGENT_URL = 'https://gemini.google.com/agent'
// The Agent response host was identified on a real signed-in Agent page. Other candidates
// and send controls still require a live probe; the bridge fails closed on mismatches.
// They can be replaced locally if Google changes its page. Never use body or generic page-wide selectors.
export const SELECTORS = Object.freeze({
  composer: 'rich-textarea [contenteditable="true"], textarea[aria-label="Enter a prompt here"], [contenteditable="true"][aria-label="Enter a prompt here"], textarea[placeholder*="커넥터"], [contenteditable="true"][role="textbox"], [contenteditable="true"][data-placeholder*="커넥터"]',
  send: 'button[aria-label="Send message"], button[aria-label="Send"], button[aria-label="Send prompt"], button[aria-label="전송"], button[aria-label="메시지 보내기"], button[aria-label="보내기"]',
  response: '[data-model-response-turn-id] [data-inline-copy-host], model-response, [data-message-role="assistant"], [data-role="assistant"], [data-author-role="assistant"], [data-message-author-role="assistant"], [data-message-role="model"], [data-role="model"]',
  busy: '[data-model-response-turn-id] [data-inline-copy-host][aria-busy="true"], button[aria-label="Stop response"], button[aria-label="Stop generating"], button[aria-label="응답 중지"], button[aria-label="생성 중지"]',
  // Optional extra Agent navigation marker (if the actual page exposes one).
  agentMarker: ''
})
export function validateAgentUrl(value) {
  let u
  try { u = new URL(String(value || '').trim()) } catch { throw new Error('Gemini Agent 탭의 전체 HTTPS 주소를 입력해 주세요.') }
  if (u.origin !== 'https://gemini.google.com' || u.username || u.password || u.hash || [...u.searchParams].some(([k,v]) => k !== 'pli' || v !== '1') || !/^\/(?:u\/\d+\/)?agent\/?$/.test(u.pathname)) throw new Error('gemini.google.com의 Agent 탭 주소만 허용합니다(pli=1 이외의 쿼리·해시 없이).')
  return u.origin + u.pathname.replace(/\/$/, '')
}
export function normalizeConfig(value) {
  if (!value || typeof value !== 'object') throw new Error('Gemini Agent 설정이 필요합니다.')
  const url = validateAgentUrl(value.url || DEFAULT_AGENT_URL)
  const selectors = { ...SELECTORS }
  for (const k of Object.keys(SELECTORS)) {
    if (value.selectors?.[k] === undefined) continue
    const v = value.selectors[k]
    if (typeof v !== 'string' || v.length > 1000 || (!v.trim() && k !== 'agentMarker')) throw new Error('Gemini Agent 선택자 설정을 확인해 주세요.')
    selectors[k] = v.trim()
  }
  return { url, selectors }
}
export const configPath = (home = HOME) => path.join(home, 'gemini-agent.json')
export function readAgentConfig(home = HOME) {
  try { return normalizeConfig(JSON.parse(fs.readFileSync(configPath(home), 'utf8'))) } catch (e) { return e.code === 'ENOENT' ? normalizeConfig({}) : null }
}
export function writeAgentConfig(value, home = HOME) {
  const config = normalizeConfig(value)
  fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  const f = configPath(home)
  fs.writeFileSync(f + '.tmp', JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
  fs.renameSync(f + '.tmp', f); fs.chmodSync(f, 0o600)
  return config
}
