import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parseAndroidQuota,collectAndroid,androidObservation,adbTransport} from '../android-quota.mjs'
const now=Date.UTC(2026,11,20,14,44)
const app={bird:'com.naver.nep',pickle:'com.pickle.client'}
function xml(id,labels){return '<hierarchy>'+labels.map((v,i)=>{const [text,clickable]=Array.isArray(v)?v:[v,false];return '<node package="'+app[id]+'" text="'+text+'" content-desc="" clickable="'+clickable+'" enabled="true" bounds="[0,'+(i*20)+'][100,'+(i*20+20)+']" />'}).join('')+'</hierarchy>'}
const bird=xml('bird',['사용량·저장 공간','사용량','오늘 사용량','0%','매일 오전 4시 초기화','4시간 16분 남음','일별 현황 (최근 7일)','6%','0%','초기화 쿠폰 0장'])
const pickle=xml('pickle',['나의 피클','일일 사용량 한도','25% 사용','매일 새벽 4시에 한도가 초기화돼요','12월 23일까지 사용량 한도 2배 이벤트 중!','한도 초기화 티켓'])
test('actual daily usage only: ignores historical bars, uses confirmed KST reset',()=>{
 assert.equal(parseAndroidQuota('bird',bird,now).remaining,100)
 assert.equal(parseAndroidQuota('bird',bird,now).resetAt,Date.UTC(2026,11,20,19))
 assert.equal(parseAndroidQuota('pickle',pickle,now).remaining,75)
 assert.equal(parseAndroidQuota('bird',pickle,now),null)
 assert.equal(parseAndroidQuota('bird',bird.replace('오늘 사용량','지난 사용량'),now),null)
 assert.equal(parseAndroidQuota('bird',bird.replace('0%','1000%'),now),null)
 assert.equal(parseAndroidQuota('bird',bird.replace('매일 오전 4시 초기화','초기화 모름'),now),null)
 assert.equal(parseAndroidQuota('bird',bird.replace('0%','0% 23%'),now),null)
})
test('dedicated device refresh only taps exact unique usage item; never coupons or settings guesses',async()=>{
 const settings=xml('bird',['설정',['사용량·저장 공간',true],['초기화 쿠폰 쓰기',true]])
 const make=(middle)=>{const pages=[bird,middle,bird];const calls=[];return {calls,transport:{dump:async()=>pages.shift(),back:async()=>calls.push('back'),tap:async(...args)=>calls.push(args)}}}
 const good=make(settings)
 assert.equal((await collectAndroid({provider:'bird',transport:good.transport,refresh:true,now:()=>now,wait:async()=>{}})).remaining,100)
 assert.deepEqual(good.calls,['back',['bird',50,30]])
 const bad=make(xml('bird',[['초기화 쿠폰 쓰기',true]]))
 await assert.rejects(collectAndroid({provider:'bird',transport:bad.transport,refresh:true,now:()=>now,wait:async()=>{}}),/navigation/)
 assert.deepEqual(bad.calls,['back'])
 const wrong=make(settings);wrong.transport.dump=async()=>pickle
 await assert.rejects(collectAndroid({provider:'bird',transport:wrong.transport,refresh:true,now:()=>now,wait:async()=>{}}))
 assert.deepEqual(wrong.calls,[])
})
test('private scalar cache expires and preserves newer Pickle events',t=>{
 const home=mkdtempSync(join(tmpdir(),'android-usage-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
 let at=now;const q=androidObservation(home,()=>at),w=parseAndroidQuota('pickle',pickle,now)
 assert.throws(()=>q.accept('bird',w));assert.throws(()=>q.accept('pickle',{...w,xml:pickle}))
 assert.equal(q.accept('pickle',w),true);assert.equal(q.accept('pickle',w),false)
 const input=[{id:'pickle',quota:{windows:[]}},{id:'bird',quota:{windows:[]}}]
 assert.equal(q.merge(input)[0].quota.windows[0].remaining,75)
 assert.equal(q.merge([{id:'pickle',quota:{windows:[{...w,source:'pickle-event',observedAt:now+1,remaining:60}]}}])[0].quota.windows[0].remaining,60)
 at+=31*60000;assert.equal(q.merge(input)[0].quota.windows[0].fresh,false)
})
test('ADB transport refuses unauthorized, network, or other foreground apps, no taps',async()=>{
 assert.throws(()=>adbTransport('192.168.1.2:5555'))
 const calls=[];const run=async(_bin,args)=>{calls.push(args);return {stdout:args[0]==='devices'?'SER device usb:1-1':'mResumedActivity: com.other/.Main'}}
 await assert.rejects(adbTransport('SER',{run}).dump('bird'),/foreground/)
 assert.ok(!calls.some(a=>a.includes('uiautomator')||a.includes('input')))
})
test('Android label nested in clickable settings list item is navigated safely',async()=>{
 const menu='<hierarchy><node package="com.naver.nep" text="설정" enabled="true" clickable="false" bounds="[0,0][200,400]"><node package="com.naver.nep" text="" enabled="true" clickable="true" bounds="[0,20][200,90]"><node package="com.naver.nep" text="사용량·저장 공간" enabled="true" clickable="false" bounds="[10,30][150,70]" /></node></node></hierarchy>'
 const pages=[bird,menu,bird],taps=[]
 const w=await collectAndroid({provider:'bird',transport:{dump:async()=>pages.shift(),back:async()=>{},tap:async(...args)=>taps.push(args)},refresh:true,now:()=>now,wait:async()=>{}})
 assert.equal(w.remaining,100);assert.deepEqual(taps,[['bird',80,50]])
})
