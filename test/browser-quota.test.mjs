import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {parseQuotaPage,mergeBrowserQuota,quotaPageText,browserQuotaCollector} from '../browser-quota.mjs'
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

test('periodic refresh requires a real reloaded dedicated document, keeps identical fresh values and preserves last good reading',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'quota-refresh-'));
 try{
  let at=now,origin=1,doReload=true,other=true,draft=false,attached=[],navigations=[],clicks=0;
  const routes={'gemini-agent':'https://gemini.google.com/usage',muse:'https://muse.ai/'};
  const id='muse',route=routes[id],target='settings',data=path.join(home,'browser-quota-'+id+'.json');
  fs.writeFileSync(path.join(home,'browser-quota-tab-'+id+'.json'),JSON.stringify({targetId:target,route}));
  const tab={url:()=>route,goto:async url=>{navigations.push(url);if(doReload)origin++},getByRole:()=>({count:async()=>1,click:async()=>{clicks++}}),evaluate:async(fn,arg)=>{const code=fn.toString();if(arg)return parseQuotaPage(arg.id,muse,arg.now);if(code.includes('drafts'))return draft?null:origin;if(code.includes('performance.timeOrigin'))return origin;if(code.includes('items')){clicks++;return true;}throw Error('unexpected evaluate')}};
  const repl={run:async body=>{const exec=new Function('listBrowserTabs','attachBrowserTab','sleep','return (async()=>{'+body.replace(/\n/g,' ')+'})()');return exec(async()=>[{targetId:target,url:route},...(other?[{targetId:'chat',url:route}]:[])],async x=>{attached.push(x);return tab},async()=>{})}};
  const collect=browserQuotaCollector(id,repl,{home,now:()=>at});
  assert.equal(await collect(),true);assert.equal(JSON.parse(fs.readFileSync(data))[0].observedAt,at);
  at+=15*60000;assert.equal(await collect(),true);const saved=fs.readFileSync(data,'utf8');assert.equal(JSON.parse(saved)[0].observedAt,at);assert.equal(JSON.parse(saved)[0].remaining,93);
  at+=15*60000;doReload=false;assert.equal(await collect(),false);assert.equal(fs.readFileSync(data,'utf8'),saved);
  at+=15*60000;doReload=true;draft=true;assert.equal(await collect(),false);assert.equal(navigations.length,3);
  at+=15*60000;draft=false;other=false;assert.equal(await collect(),false);assert.equal(attached.length,4);
  assert.deepEqual(navigations,[route,route,route]);assert.equal(clicks,4);assert.equal(fs.readFileSync(data,'utf8'),saved);
 }finally{fs.rmSync(home,{recursive:true,force:true})}
});
