import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {AsideRepl} from '../gemini-agent-bridge.mjs'
test('Aside timeout distinguishes script response from CLI shutdown, never accepts partial result',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'aside-diag-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const bin=path.join(home,'aside')
 fs.writeFileSync(bin,'#!/usr/bin/env node\nlet s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{const id=s.match(/@@[a-f0-9]{16}:/)[0];console.log(id+"true");setInterval(()=>{},1000)})\n',{mode:0o700})
 const r=new AsideRepl(bin)
 await assert.rejects(r.run('return true',400),e=>e.problem==='aside_timeout'&&e.diagnosticPhase==='process_exit')
 fs.writeFileSync(bin,'#!/usr/bin/env node\nsetInterval(()=>{},1000)\n',{mode:0o700})
 await assert.rejects(r.run('return true',400),e=>e.problem==='aside_timeout'&&e.diagnosticPhase==='script_response')
})
