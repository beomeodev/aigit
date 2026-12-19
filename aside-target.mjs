// Shared explicit target for CROWN's two browser bridges. Never switch
// the user's default Aside account, use a remote host, or open an incognito window.
import { settings } from './settings.mjs'
export function asideReplArgs(config=settings().asideBrowser) {
  const account=config?.account??'u0'
  if(typeof account!=='string'||!/^u[0-9]+(?::[A-Za-z0-9_-]{1,128})?$/.test(account))throw Object.assign(new Error('Aside 계정 설정을 확인해 주세요.'),{bridge:true,problem:'aside_config'})
  return ['repl','--host','local','--account',account,'--file','-']
}
// Never forward raw error messages; return fixed codes only. Kept self-contained
// so the same classifier can also run within the one-shot REPL wrapper.
export function classifyAside(s) {
  const t=String(s??'');
  if(/no normal browser window|parked in a background window/i.test(t))return 'aside_window';
  if(/not connected to the daemon|profile (?:is )?not running|profile .*not connected/i.test(t))return 'aside_profile';
  if(/unknown account|no such account|unknown profile|account not found|profile not found/i.test(t))return 'aside_config';
  return 'aside';
}
export function asideProblem(s){return ['aside_window','aside_profile','aside_config','aside_timeout','aside'].includes(s)?s:'aside'}
