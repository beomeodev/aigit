import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseQuotaPage,mergeBrowserQuota} from '../browser-quota.mjs'
const now=Date.UTC(2026,11,20,14,51)
const gem='Gemini\n사용량 한도\nPRO\n현재 사용량\n3% 사용됨\n오전 2:31에 초기화\n주간 한도\n12월 22일 오전 11:31에 초기화\n2% 사용됨\n업그레이드'
const muse='일반\nMeta 계정\n사용량\n무료 요금제\n7% 사용함\n12월 24일에 주간 한도가 재설정됩니다\n추가 토큰\n0% 사용함(토큰 20억개 남음)\n만료일 없음\n업그레이드'
test('screenshot-format Gemini two windows and Korean next-day reset',()=>{
 const w=parseQuotaPage('gemini-agent',gem,now)
 assert.deepEqual(w.map(x=>x.remaining),[97,98])
 assert.equal(w[0].resetAt,Date.UTC(2026,11,20,17,31));assert.equal(w[1].resetAt,Date.UTC(2026,11,22,2,31))
 assert.equal(parseQuotaPage('gemini-agent',gem.replace('3% 사용됨','3% 사용됨 80% 사용됨'),now),null)
 assert.equal(parseQuotaPage('gemini-agent',gem.replace('오전 2:31에 초기화','미확인'),now),null)
})
test('Muse weekly date-only and independent extra token balance',()=>{
 const w=parseQuotaPage('muse',muse,now);assert.equal(w[0].remaining,93);assert.equal(w[0].resetDate,'2026-12-24');assert.equal(w[0].resetAt,null);assert.equal(w[1].remainingTokens,2000000000);assert.equal(w[1].remaining,100)
 assert.equal(parseQuotaPage('muse',muse.replace('일반','채팅'),now),null)
 assert.equal(parseQuotaPage('muse',muse.replace('20억개','20개'),now)[1].remainingTokens,20)
 assert.equal(mergeBrowserQuota([{id:'unknown'}],'/nonexistent',now)[0].id,'unknown')
})
