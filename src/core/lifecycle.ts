/** Shared page lifecycle, independent of host timers or DOM APIs. */
export const PAGE_STARTUP_MS=60000;
export const PAGE_TIMEOUT_MS=120000;
export const PAGE_CLOSE_GRACE_MS=3000;
export const LIFECYCLE_CHECK_MS=1000;
type Session={seq:number;at:number;closed:boolean};
export class PageLifecycle{
 private sessions:Record<string,Session>={};
 private emptyDeadline:number|null=null;
 private started=false;
 constructor(readonlyEnabled:boolean){this.enabled=readonlyEnabled;}
 readonly enabled:boolean;
 start(now=Date.now()){
  if(this.started)return;
  this.started=true;this.emptyDeadline=now+PAGE_STARTUP_MS;
 }
 private active(now:number){
  let n=0;
  for(const key of Object.keys(this.sessions)){
   const s=this.sessions[key];
   if(now-s.at>=PAGE_TIMEOUT_MS){
    delete this.sessions[key];
   }else if(!s.closed)n++;
  }
  return n;
 }
 receive(value:unknown,now=Date.now()):boolean{
  if(!value||typeof value!=='object')return false;
  const v=value as {id?:unknown;seq?:unknown;event?:unknown};
  if(typeof v.id!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(v.id)||typeof v.seq!=='number'||!Number.isSafeInteger(v.seq)||v.seq<1||(v.event!=='heartbeat'&&v.event!=='close'))return false;
  if(!this.enabled)return true;
  this.active(now);
  const key='$'+v.id,previous=this.sessions[key];
  if(previous&&v.seq<=previous.seq)return true; // delayed/duplicate packets
  if(!previous&&Object.keys(this.sessions).length>=4096)return false;
  this.sessions[key]={seq:v.seq,at:now,closed:v.event==='close'};
  if(this.active(now)>0)this.emptyDeadline=null;
  else if(!previous||!previous.closed)this.emptyDeadline=now+PAGE_CLOSE_GRACE_MS;
  return true;
 }
 shouldStop(now=Date.now()):boolean{
  if(!this.enabled||!this.started)return false;
  if(this.active(now)>0)return false;
  // Null deadline means the last open page expired without a close message.
  return this.emptyDeadline===null||now>=this.emptyDeadline;
 }
}
