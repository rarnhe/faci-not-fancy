import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {createServer as createHttpServer,request as httpRequest} from 'node:http';
import {mkdtempSync,mkdirSync,copyFileSync,readFileSync,rmSync,readdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
const ROOT=fileURLToPath(new URL('../',import.meta.url)),DIST=join(ROOT,'dist');
const win=process.platform==='win32',mac=process.platform==='darwin';
const modes=['node',...(win?['wscript']:mac?['osascript']:[])];
const system=process.env.SystemRoot||'C:\\Windows';
async function waitFor<T>(fn:()=>T|undefined|Promise<T|undefined>,ms:number,message:string):Promise<T>{
 const until=Date.now()+ms;while(Date.now()<until){const v=await fn();if(v!==undefined)return v;await delay(100);}throw Error(message);
}
async function rebind(port:number){
 const s=createServer();await new Promise<void>((resolve,reject)=>{s.once('error',reject);s.listen(port,'127.0.0.1',resolve);});
 await new Promise<void>((r,j)=>s.close(e=>e?j(e):r()));
}
for(const mode of modes)test(mode+' auto-exits after last page, preserves refresh/multiple pages and releases the same port',{timeout:90000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-lifecycle-host-')),assets=join(root,'assets'),temp=join(root,'tmp');
 mkdirSync(temp);if(mode==='node'){mkdirSync(assets);}
 let nativePort=0;
 if(mode==='wscript'){
  const reserve=createServer();
  await new Promise<void>((resolve,reject)=>{reserve.once('error',reject);reserve.listen(0,'127.0.0.1',resolve);});
  const address=reserve.address();assert.ok(address&&typeof address!=='string');nativePort=address.port;
  await new Promise<void>((resolve,reject)=>reserve.close(e=>e?reject(e):resolve()));
 }
 const env:NodeJS.ProcessEnv={...process.env,TEMP:temp,TMP:temp,PORT:String(nativePort),FACI_ASSETS:assets,...(win?{LOCALAPPDATA:temp}:{})};
 delete env.FACI_NO_BROWSER;if(mode!=='node')delete env.FACI_ASSETS;
 let exe:string,args:string[];
 if(mode==='node'){exe=process.execPath;args=[join(ROOT,'src','hosts','node.ts')];}
 else if(mode==='wscript'){exe=join(system,'System32','wscript.exe');const script=join(root,'FACInotFancy_cscript.js');copyFileSync(join(DIST,'FACInotFancy_cscript.js'),script);for(const file of ['WshHttpServer.dll','WshHttpServer.manifest'])copyFileSync(join(DIST,file),join(root,file));args=['//B','//E:JScript',script,join(root,'WshHttpServer.manifest')];}
 else{exe='/usr/bin/osascript';const script=join(root,'FACInotFancy_'+mode+'.js');copyFileSync(join(DIST,'FACInotFancy_'+mode+'.js'),script);args=['-l','JavaScript',script];}
 const child=spawn(exe,[...args,'--no-open'],{cwd:ROOT,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 let output='';
 child.stdout.on('data',b=>output+=String(b));child.stderr.on('data',b=>output+=String(b));
 try{
  const port=await waitFor(async()=>{
   if(child.exitCode!==null)throw Error('Host exited: '+output);
   if(mode==='wscript'){
    try{const response=await fetch('http://127.0.0.1:'+nativePort+'/viewer/cad-layout.json',{signal:AbortSignal.timeout(800)});
     if(response.status===200)return nativePort;
    }catch{}
   }else{const match=output.match(new RegExp('http://127[.]0[.]0[.]1:([0-9]+)/viewer/index[.]html'));if(match)return Number(match[1]);}
  },35000,'host not ready: '+mode);
  const base='http://127.0.0.1:'+port;
  const ping=async()=>{const r=await fetch(base+'/viewer/cad-layout.json',{signal:AbortSignal.timeout(10000)});assert.equal(r.status,200);};
  const send=async(id:string,seq:number,event:string)=>{const r=await fetch(base+'/viewer/page-lifecycle',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({id,seq,event}),signal:AbortSignal.timeout(10000)});assert.equal(r.status,200,await r.clone().text());};
  // Actual browser lifecycle on Windows WScript and Linux Node. Other
  // native hosts use the identical HTTP messages without installing Chromium.
  if(mode==='wscript'||mode==='node'&&!win&&!mac){
   // Observe the real network delivery, not Playwright response events
   // from documents that have already been destroyed. The relay forwards
   // every browser request to the real native host; no synthetic close.
   const delivered:{id:string;seq:number;event:string}[]=[];
   const relay=createHttpServer((req,res)=>{
    const chunks:Buffer[]=[];
    req.on('data',b=>chunks.push(Buffer.from(b)));
    req.on('end',()=>{
     const body=Buffer.concat(chunks),headers={...req.headers,host:'127.0.0.1:'+port};
     if(headers.origin)headers.origin=base;
     const upstream=httpRequest({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers,agent:false},up=>{
      if(req.url==='/viewer/page-lifecycle'&&up.statusCode===200){
       try{delivered.push(JSON.parse(body.toString('utf8')));}catch{}
      }
      res.writeHead(up.statusCode||502,up.headers);up.pipe(res);
     });
     upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
     upstream.end(body);
    });
   });
   await new Promise<void>((r,j)=>{relay.once('error',j);relay.listen(0,'127.0.0.1',r);});
   const address=relay.address();assert.ok(address&&typeof address!=='string');
   const browserURL='http://127.0.0.1:'+address.port+'/viewer/index.html';
   try{
    const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    try{
     const ctx=await browser.newContext();
     const load=async(page:Awaited<ReturnType<typeof ctx.newPage>>,reload=false)=>{
      const prior=new Set(delivered.map(v=>v.id));
      if(reload)await page.reload();else await page.goto(browserURL);
      const active=await waitFor(()=>delivered.find(v=>v.event==='heartbeat'&&!prior.has(v.id))?.id,15000,'new document did not register');
      // The native CAD test separately verifies actual WebGL rendering.
      // Here a delivered heartbeat proves the page script ran; avoid GPU-dependent timing.
      return active;
     };
     const closed=async(id:string)=>{await waitFor(()=>delivered.some(v=>v.id===id&&v.event==='close')?true:undefined,15000,'pagehide notification did not reach host: '+id);};
     const p=await ctx.newPage(),original=await load(p),pId=await load(p,true);await closed(original);
     const q=await ctx.newPage(),qId=await load(q);
     await p.goto('about:blank');await closed(pId);await p.close();
     await delay(4200);await ping();
     const before=delivered.filter(v=>v.id===qId&&v.event==='heartbeat').length;
     await waitFor(()=>delivered.filter(v=>v.id===qId&&v.event==='heartbeat').length>before?true:undefined,12000,'surviving tab heartbeat missing');
     await q.goto('about:blank');await closed(qId);await q.close();
     // Keep the browser alive until the last close is processed and the
     // native host stops; browser shutdown cannot discard a queued beacon.
     await waitFor(()=>child.exitCode!==null||child.signalCode!==null?true:undefined,15000,'host did not auto-exit after delivered close events: '+JSON.stringify(delivered));
    }finally{await browser.close();}
   }finally{relay.closeAllConnections();await new Promise<void>(r=>relay.close(()=>r()));}
  }else{
   const a='aaaaaaaaaaaaaaaa',b='bbbbbbbbbbbbbbbb',fresh='cccccccccccccccc';
   await send(a,1,'heartbeat');await send(b,1,'heartbeat');await send(a,2,'close');
   await delay(4200);await ping();
   await send(b,2,'close');await delay(500);await send(fresh,1,'heartbeat');await delay(4200);await ping();
   await send(fresh,2,'close');
  }
  const closedAt=Date.now();
  await waitFor(()=>child.exitCode!==null||child.signalCode!==null?true:undefined,12000,'host did not auto-exit');
  assert.equal(child.exitCode,0,output);
  // Prove another process can bind the exact same port, not just a failed GET.
  await rebind(port);
  console.log(mode+' released port '+port+' after last page ('+(Date.now()-closedAt)+' ms)');
 }finally{
  if(child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit;}
  rmSync(root,{recursive:true,force:true,maxRetries:15,retryDelay:200});
 }
});
