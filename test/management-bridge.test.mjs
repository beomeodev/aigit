import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomBytes} from 'node:crypto';
import {createManagementBridge} from '../crown-management-bridge.mjs';
test('management discovery is stable; calls are opt-in, per OAuth client and guest epoch, revocable, and fixed loopback',async()=>{
 const home=mkdtempSync(join(tmpdir(),'management-bridge-')),me={gid:'guest',client:'client',salt:'epoch'},token=randomBytes(32).toString('base64url'),id=randomBytes(16).toString('hex');
 const identity=createHash('sha256').update(JSON.stringify([me.gid,me.client,me.salt])).digest('hex');
 const calls=[],bridge=createManagementBridge({home,fetcher:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({ok:true})};}});
 const file=join(home,'management-access.json'),save=role=>writeFileSync(file,JSON.stringify({version:1,grants:role?[{identity,id,role,token}]:[]}),{mode:0o600});
 try{
  const catalog=bridge.tools(me);assert.equal(catalog.length,17);const ops=catalog.find(t=>t.name==='crown_management_operation_plan').inputSchema.properties.operation.enum;for(const op of ['assistant_test_batch','assistant_request','assistant_cancel','assistant_read','assistant_reflect','assistant_cleanup'])assert(ops.includes(op));assert.deepEqual(bridge.tools(null),[]);
  assert(catalog.every(t=>t.description.includes('권한 필요')));
  await assert.rejects(bridge.call(me,'crown_management_list',{}),/management_denied/);
  save('read');assert.deepEqual(bridge.tools(me),catalog);
  for(const foreign of [{...me,client:'foreign'},{...me,salt:'rotated'}]){
   assert.deepEqual(bridge.tools(foreign),catalog);
   await assert.rejects(bridge.call(foreign,'crown_management_list',{}),/management_denied/);
  }
  await assert.rejects(bridge.call(me,'crown_management_cleanup_execute',{}),/management_denied/);
  await bridge.call(me,'crown_management_list',{kind:'todo'});
  assert.equal(calls[0].url,'http://127.0.0.1:48720/api/internal/management');
  assert.equal(calls[0].options.headers.authorization,'Bearer '+token);
  assert.equal(calls[0].options.redirect,'error');assert.equal(calls.length,1);
  save('maintain');assert.deepEqual(bridge.tools(me),catalog);save(null);assert.deepEqual(bridge.tools(me),catalog);
  await assert.rejects(bridge.call(me,'crown_management_list',{}),/management_denied/);
 }finally{rmSync(home,{recursive:true,force:true});}
});
