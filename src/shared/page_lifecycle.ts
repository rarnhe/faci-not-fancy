/** A fresh ID per document; duplicated tabs do not share sessionStorage. */
export function startPageLifecycle(){
 const random=new Uint8Array(16);crypto.getRandomValues(random);
 const id=Array.from(random,n=>n.toString(16).padStart(2,'0')).join('');
 const endpoint='./page-lifecycle';
 let seq=0,active=true,timer:ReturnType<typeof setInterval>|undefined;
 const send=(event:'heartbeat'|'close')=>{
  const body=JSON.stringify({id,seq:++seq,event});
  if(event==='close'&&navigator.sendBeacon){
   try{if(navigator.sendBeacon(endpoint,new Blob([body],{type:'application/json'})))return;}catch{}
  }
  void fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true,cache:'no-store'}).catch(()=>{});
 };
 const heartbeat=()=>{if(active)send('heartbeat');};
 const resume=()=>{if(active&&timer!==undefined)return;active=true;heartbeat();timer=setInterval(heartbeat,5000);};
 const stop=()=>{if(!active)return;active=false;if(timer!==undefined)clearInterval(timer);timer=undefined;send('close');};
 window.addEventListener('pagehide',stop);
 window.addEventListener('pageshow',resume);
 document.addEventListener('visibilitychange',heartbeat);
 resume();
}
