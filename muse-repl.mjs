// Muse's old long-running piped REPL waits for stdin EOF on recent Aside CLI.
// Attach to an already-open, unique Muse tab for each one-shot command.
import {quotaBinding} from './browser-quota.mjs'
import { AsideRepl } from './gemini-agent-bridge.mjs'
import { normalizeMuseProblem, MUSE_PROBLEMS } from './connection-health.mjs'
export const museError = problem => Object.assign(new Error(MUSE_PROBLEMS[normalizeMuseProblem(problem)]),{problem:normalizeMuseProblem(problem)})
export function museThreadUrl(value) {
  try {
    const u=new URL(value)
    return u.origin==='https://muse.ai' && !u.username && !u.password && !u.search && !u.hash && /^\/thread\/[A-Za-z0-9_-]+\/?$/.test(u.pathname) ? u.origin+u.pathname.replace(/\/$/,'') : null
  } catch { return null }
}
export class MuseRepl {
  constructor(bin, transport=new AsideRepl(bin)) {this.transport=transport;this.targetId=null;this.chain=Promise.resolve()}
  run(body, timeout=30000) {
    const task=this.chain.then(async()=>{
      const pinned=JSON.stringify(this.targetId),excluded=JSON.stringify(quotaBinding('muse')?.targetId||null)
      const attach=`const pinned=${pinned}; const excluded=${excluded}; const valid=raw=>{try{const u=new URL(raw);return u.origin==='https://muse.ai'&&!u.username&&!u.password}catch{return false}}; const tabs=(await listBrowserTabs()).filter(t=>typeof t.targetId==='string'&&t.targetId!==excluded&&valid(t.url)); const picks=pinned?tabs.filter(t=>t.targetId===pinned):tabs; if(picks.length!==1)return {problem:pinned?'tab_changed':tabs.length?'multiple_tabs':'no_tab'}; const chosen=picks[0]; const mp=await attachBrowserTab(chosen.targetId); if(!valid(mp.url()))return {problem:'wrong_page'};`
      let res
      try{res=await this.transport.run(attach+` const value=await(async()=>{ ${body} })(); return {targetId:chosen.targetId,value}`,timeout)}
      catch(e){const failure=museError(typeof e?.problem==='string'&&e.problem.startsWith('aside')?e.problem:'aside');if(['process_exit','script_response'].includes(e?.diagnosticPhase))failure.diagnosticPhase=e.diagnosticPhase;throw failure}
      if(res?.problem)throw museError(res.problem)
      if(typeof res?.targetId!=='string'||(this.targetId&&res.targetId!==this.targetId)||!Object.hasOwn(res,'value'))throw museError('tab_changed')
      this.targetId=res.targetId
      return res.value
    })
    this.chain=task.catch(()=>{})
    return task
  }
  close(){this.transport.close()}
}

