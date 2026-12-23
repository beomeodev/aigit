// Persistent delivery ledger; the caller commits the room cursor and ledger in one write.
import {createHash} from 'node:crypto'
export const retryDelays=[2000,8000,30000,120000,600000,3600000,21600000]
export const eventKey=(gid,salt,rid,n)=>'evt_'+createHash('sha256').update(JSON.stringify([gid,salt,rid,n])).digest('hex').slice(0,32)
export function enqueue(c,id,s,r,hit,now){
  c.outbox ||= {};s.seen ||= {}
  let changed=false
  const start=s.seen[r.id]??Math.max(0,r.messages.length-1)
  for(let i=start;i<r.messages.length;i++){
    const m=r.messages[i]
    if(hit(m)){
      const key=eventKey(s.gid,s.salt,r.id,m.n)
      if(!c.outbox[key]){
        c.outbox[key]={id:key,gid:s.gid,salt:s.salt,sub:id,room:r.id,n:m.n,state:'queued',attempts:0,nextAt:now,createdAt:now}
      }
    }
    s.seen[r.id]=i+1;changed=true
  }
  return changed
}
export function deliveryResult(e,res,now){
  if(e.state!=='queued')return
  if(res.ok){e.state='accepted';e.acceptedAt=now;delete e.error;return}
  e.error=res.status?String(res.status):String(res.why||'network')
  if(res.status===410){e.state='paused';return}
  if((res.status>=400&&res.status<500&&![408,429].includes(res.status))||res.why==='bad_url'||e.attempts>retryDelays.length){e.state='failed';return}
  e.nextAt=now+retryDelays[e.attempts-1]
}
export function claim(e,now){
  if(!['accepted','queued','paused','failed'].includes(e.state))return false
  e.state='claimed';e.claimedAt=now;return true
}
export function complete(e,n,now){e.state='completed';e.replyN=n;e.completedAt=now}
