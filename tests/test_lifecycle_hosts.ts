import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {mkdtempSync,mkdirSync,copyFileSync,readFileSync,rmSync,readdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
const ROOT=fileURLToPath(new URL('../',import.meta.url)),DIST=join(ROOT,'dist');
const win=process.platform==='win32',mac=process.platform==='darwin';
const modes=['node',...(win?['wscript']:mac?['osascript','automator']:[])];
const system=process.env.SystemRoot||'C:\\Windows';
async function waitFor<T>(fn:()=>T|undefined,ms:number,message:string):Promise<T>{
 const until=Date.now()+ms;while(Date.now()<until){const v=fn();if(v!==undefined)return v;await delay(100);}throw Error(message);
}
async function rebind(port:number){
 const s=createServer();await new Promise<void>((resolve,reject)=>{s.once('error',reject);s.listen(port,'127.0.0.1',resolve);});
 await new Promise<void>((r,j)=>s.close(e=>e?j(e):r()));
}
for(const mode of modes)test(mode+' auto-exits after last page, preserves refresh/multiple pages and releases the same port',{timeout:90000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-lifecycle-host-')),assets=join(root,'assets'),temp=join(root,'tmp');
 mkdirSync(assets);mkdirSync(temp);copyFileSync(join(DIST,'assets','index.html'),join(assets,'index.html'));
 const env:NodeJS.ProcessEnv={...process.env,TEMP:temp,TMP:temp,PORT:'0',FACI_ASSETS:assets};
 delete env.FACI_NO_BROWSER;
 let exe:string,args:string[];
 if(mode==='node'){exe=process.execPath;args=[join(ROOT,'src','hosts','node.ts')];}
 else if(mode==='wscript'){exe=join(system,'System32','wscript.exe');const script=join(root,'FACInotFancy_wsh.js');copyFileSync(join(DIST,'FACInotFancy_wsh.js'),script);args=['//B','//E:JScript',script];}
 else{exe='/usr/bin/osascript';const script=join(root,'FACInotFancy_'+mode+'.js');copyFileSync(join(DIST,'FACInotFancy_'+mode+'.js'),script);args=['-l','JavaScript',script];}
 const child=spawn(exe,[...args,'--no-open'],{cwd:ROOT,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 let output='',proxy:{pid:number;port:number}|undefined,folder:string|undefined;
 child.stdout.on('data',b=>output+=String(b));child.stderr.on('data',b=>output+=String(b));
 try{
  const port=await waitFor(()=>{
   if(child.exitCode!==null)throw Error('Host exited: '+output);
   if(mode==='wscript'){
    for(const name of readdirSync(temp)){
     const p=join(temp,name,'ready.json');if(name.startsWith('faci-http-')&&existsSync(p)){const info=JSON.parse(readFileSync(p,'utf8'));proxy=info;folder=join(temp,name);return Number(info.port);}
    }
   }else{const m=output.match(/http:\/\/127\.0\.0\.1:(\d+)\/viewer\/index\.html/);if(m)return Number(m[1]);}
  },35000,'host not ready: '+mode);
  const base='http://127.0.0.1:'+port,url=base+'/viewer/index.html';
  const ping=async()=>{const r=await fetch(base+'/viewer/cad-layout.json',{signal:AbortSignal.timeout(10000)});assert.equal(r.status,200);};
  const send=async(id:string,seq:number,event:string)=>{const r=await fetch(base+'/viewer/page-lifecycle',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({id,seq,event}),signal:AbortSignal.timeout(10000)});assert.equal(r.status,200,await r.clone().text());};
  // Actual browser lifecycle on Windows WScript and Linux Node. Other
  // native hosts use the identical HTTP messages without installing Chromium.
  if(mode==='wscript'||mode==='node'&&!win&&!mac){
   const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
   try{
    const ctx=await browser.newContext();
    const load=async(page:Awaited<ReturnType<typeof ctx.newPage>>,reload=false)=>{
     const registered=page.waitForResponse(r=>r.url().endsWith('/page-lifecycle')&&r.request().method()==='POST'&&r.status()===200);
     if(reload)await page.reload();else await page.goto(url);
     await registered;await page.waitForSelector('#fab-stage canvas');
    };
    const p=await ctx.newPage();await load(p);await load(p,true);
    const q=await ctx.newPage();await load(q);
    // Wait for actual delivery before destroying the document/context.
    // Chromium may cancel a queued beacon if the whole browser is killed.
    const leave=async(page:Awaited<ReturnType<typeof ctx.newPage>>)=>{
     const closed=ctx.waitForEvent('response',{predicate:r=>r.url().endsWith('/page-lifecycle')&&r.request().method()==='POST'&&r.request().postDataJSON()?.event==='close'&&r.status()===200,timeout:20000});
     await page.goto('about:blank');await closed;await page.close();
    };
    await leave(p);await delay(4200);await ping();
    // A real heartbeat after 5s proves the surviving tab is registered.
    const beat=q.waitForResponse(r=>r.url().endsWith('/page-lifecycle')&&r.status()===200,{timeout:12000});await beat;
    // Explicit pagehide on navigation and then close the only remaining tab.
    await leave(q);
   }finally{await browser.close();}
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
  if(proxy){await waitFor(()=>{try{process.kill(proxy!.pid,0);return undefined;}catch{return !existsSync(folder!)?true:undefined;}},10000,'proxy or rendezvous survived graceful exit');}
  await rebind(port);
  console.log(mode+' released port '+port+' after last page ('+(Date.now()-closedAt)+' ms)');
 }finally{
  if(child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit;}
  if(proxy){try{process.kill(proxy.pid);}catch{}}
  rmSync(root,{recursive:true,force:true,maxRetries:15,retryDelay:200});
 }
});
