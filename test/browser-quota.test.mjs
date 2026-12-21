import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseQuotaPage,mergeBrowserQuota,quotaPageText} from '../browser-quota.mjs'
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

test('Gemini and Muse parsers survive the exact Aside single-line transport',()=>{
 const flattened=parseQuotaPage.toString().replace(/\n/g,' ');
 const transported=new Function(`return (${flattened})`)();
 assert.deepEqual(transported('gemini-agent',gem,now),parseQuotaPage('gemini-agent',gem,now));
 assert.deepEqual(transported('muse',muse,now),parseQuotaPage('muse',muse,now));
 const desktop='Pro\n사용량 한도\nPRO\n1분 전에 업데이트됨\n현재 사용량\n0% 사용됨\n오후 10:31에 초기화\n주간 한도\n12월 22일 오전 11:31에 초기화\n2% 사용됨\nAI Ultra(으)로 사용량 5배 늘리기\n사용량 설정\n추가 사용량';
 const rows=transported('gemini-agent',desktop,Date.UTC(2026,11,21,10,12));
 assert.deepEqual(rows.map(x=>x.remaining),[100,98]);
 assert.deepEqual(rows.map(x=>x.resetAt),[Date.UTC(2026,11,21,13,31),Date.UTC(2026,11,22,2,31)]);
 assert.equal(transported('gemini-agent',desktop.replace('0% 사용됨','0% 사용됨 10% 사용됨'),Date.UTC(2026,11,21,10,12)),null);
});

test('Muse desktop dialog is isolated from background chat and repeated general labels',()=>{
 const desktop='설정\n일반\n일반\n사용량\n무료 요금제\n12월 24일에 주간 한도가 재설정됩니다\n8% 사용함\n추가 토큰\n0% 사용함(토큰 20억개 남음)\n만료일 없음\n언어';
 const element=(innerText,editors=[])=>({innerText,getBoundingClientRect:()=>({width:100,height:100}),closest:()=>null,querySelectorAll:()=>editors});
 const editor=element('');const dialog=element(desktop);const body=element('background chat',[editor]);
 const doc={body,querySelectorAll:()=>[dialog]};
 const transported=new Function(`return (${quotaPageText.toString().replace(/\n/g,' ')})`)();
 assert.equal(transported('muse',doc),desktop);
 assert.deepEqual(parseQuotaPage('muse',desktop,now).map(w=>w.remaining),[92,100]);
 assert.equal(parseQuotaPage('muse',desktop,now)[1].remainingTokens,2000000000);
 assert.equal(transported('muse',{body,querySelectorAll:()=>[]}),null);
 assert.equal(transported('muse',{body,querySelectorAll:()=>[dialog,dialog]}),null);
 assert.equal(transported('muse',{body,querySelectorAll:()=>[element(desktop,[editor])]}),null);
 assert.equal(transported('gemini-agent',doc),null);
 assert.equal(parseQuotaPage('muse',desktop.replace('일반\n일반','일반\n일반\n일반'),now),null);
});
