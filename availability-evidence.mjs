// F42: only native bridge-reported outcomes. Never infer success from a room name or text.
export function outcomeProvider(p){
  if(p?.machine==='pickle-inbox'&&p.harness==='pickle')return 'pickle'
  if(p?.machine==='muse'||p?.machine==='gemini-agent')return p.machine
  if(p?.machine==='toolrun'&&['codex','antigravity'].includes(p.harness))return p.harness
  return null
}
export function recordBridgeOutcome(room,p,status,at=Date.now()){
  const provider=outcomeProvider(p)
  if(!provider||!['verified','failed'].includes(status)||!Number.isSafeInteger(at)||at<=0)return
  room.bridgeOutcomes??={}
  const old=room.bridgeOutcomes[provider]
  room.bridgeOutcomes[provider]={status,at,lastVerifiedAt:status==='verified'?at:old?.lastVerifiedAt??null}
}
export function latestBridgeOutcomes(rooms){
  const out={}
  for(const r of rooms)for(const [id,v] of Object.entries(r.bridgeOutcomes||{})){
    if(!['muse','gemini-agent','codex','antigravity','pickle'].includes(id)||!['verified','failed'].includes(v?.status)||!Number.isSafeInteger(v.at)||v.at<=0)continue
    const old=out[id],verified=Number.isSafeInteger(v.lastVerifiedAt)&&v.lastVerifiedAt>0&&v.lastVerifiedAt<=v.at?v.lastVerifiedAt:null
    const latest=old&&old.at>=v.at?old:{status:v.status,at:v.at}
    out[id]={status:latest.status,at:latest.at,lastVerifiedAt:Math.max(old?.lastVerifiedAt||0,verified||0)||null}
  }
  return out
}
