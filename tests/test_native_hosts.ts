import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,readFileSync,rmSync,readdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {parseNotes,serializeNotes} from '../src/core/notes.ts';
import {DATE,EARLIER,MANUAL,pair,prepare} from './notes_fixture.ts';
import {gifWorkbook,loopingGif} from './gif_workbook_fixture.ts';
import {createCoreApplication} from '../src/core/application.ts';
import {createNodeFilePort} from '../src/adapters/node-fs.ts';
import {createDomXmlPort} from '../src/adapters/dom-xml.ts';
import {buildBrowserResources} from '../build.ts';
import {PSD_FIXTURE,OCTAVE_FIXTURE,buildEmbeddedFixture} from './embedded_fixture.ts';
import {chromium} from 'playwright';
const DIST=fileURLToPath(new URL('../dist/',import.meta.url));
const windows=process.platform==='win32',mac=process.platform==='darwin';
const modes=windows?['wsh']:mac?['osascript','automator']:[];
const nativeEnv:NodeJS.ProcessEnv={...process.env,FACI_NO_BROWSER:'1',PORT:'0',PATH:windows?join(process.env.SystemRoot||'C:\\Windows','System32')+';'+(process.env.SystemRoot||'C:\\Windows'):'/usr/bin:/bin:/usr/sbin:/sbin',NODE_PATH:'',NODE_OPTIONS:''};
delete nativeEnv.FACI_ASSETS;delete nativeEnv.FACI_NODE;
for(const mode of modes)test('standalone '+mode+' runs complete native HTTP CAD with no Node in PATH or sibling files',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-native-')),release=join(root,'portable app'),outside=join(root,'other cwd'),assets=windows?release:join(release,'assets');
 mkdirSync(assets,{recursive:true});mkdirSync(outside);
 const name='FACInotFancy_'+mode+'.js',script=join(release,name);
 if(windows){const output=join(root,'fixture-build');await buildEmbeddedFixture(output);copyFileSync(join(output,name),script);}else{copyFileSync(join(DIST,name),script);copyFileSync(join(DIST,'assets','index.html'),join(assets,'index.html'));}
 prepare(assets);
 const workbook=gifWorkbook(true,true),xlsx=join(assets,'drawing.xlsx');writeFileSync(xlsx,workbook);
 const notePath=join(assets,'drawing.csv'),svg='<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="white"/></svg>';
 if(!windows){writeFileSync(join(assets,'PSD_base.svg'),svg);writeFileSync(join(assets,'1-3-Octave_base.svg'),svg);}writeFileSync(join(assets,'Z_MACHINE','Z_MACHINE_'+DATE+'_+X_PSD.csv'),'x,y\n1,2\n');
 assert.deepEqual(readdirSync(release).sort(),(windows?['drawing.xlsx','A_MACHINE','Z_MACHINE',name]:['assets',name]).sort());
 const executable=windows?join(process.env.SystemRoot||'C:\\Windows','System32','cscript.exe'):'/usr/bin/osascript';
 const args=windows?['//nologo','//E:JScript',script]:['-l','JavaScript',script];
 const run=(...extra:string[])=>{const r=spawnSync(executable,[...args,...extra],{env:nativeEnv,cwd:outside,encoding:'utf8',timeout:60000,windowsHide:true});assert.ifError(r.error);assert.equal(r.status,0,JSON.stringify({stdout:r.stdout,stderr:r.stderr}));assert.match(r.stdout+r.stderr,/OK/);};
 try{
  run('--check');
  if(windows){
   const system=process.env.SystemRoot||'C:\\Windows';
   for(const folder of ['System32','SysWOW64']){
    const exe=join(system,folder,'cscript.exe');if(!existsSync(exe))continue;
    const r=spawnSync(exe,['//nologo','//E:JScript',script,'--check'],{env:nativeEnv,cwd:outside,encoding:'utf8',timeout:60000,windowsHide:true});
    assert.ifError(r.error);assert.equal(r.status,0,folder+': '+r.stdout+' '+r.stderr);assert.match(r.stdout,/OK/);console.log(folder+' classic cscript --check: PASS');
   }
  }
  run('--sync-notes');
  assert.ok(readFileSync(notePath,'utf8').startsWith('\uFEFFA_MACHINE,'),'native CSV has no header');
  const first=parseNotes(readFileSync(notePath,'utf8'));assert.deepEqual(first,[{folder:'A_MACHINE',timestamp:DATE,note:''},{folder:'Z_MACHINE',timestamp:DATE,note:''}]);
  first[1].note=MANUAL;writeFileSync(notePath,'\uFEFF文本框,时间,备注\r\n'+serializeNotes(first).slice(1));
  run('--sync-notes');assert.equal(readFileSync(notePath,'utf8'),serializeNotes(first),'native old header migration preserves notes without new keys');
  pair(assets,'Z_MACHINE',EARLIER);
  run('--sync-notes');const second=parseNotes(readFileSync(notePath,'utf8'));assert.deepEqual(second.map(r=>[r.folder,r.timestamp,r.note]),[['A_MACHINE',DATE,''],['Z_MACHINE',EARLIER,''],['Z_MACHINE',DATE,MANUAL]]);
  const before=readFileSync(notePath);run('--sync-notes');assert.deepEqual(readFileSync(notePath),before);
  if(windows)rmSync(notePath); // prove normal startup creates sibling CSV too
  const child=spawn(executable,[...args,...(mode==='automator'?[assets]:['--no-browser','--port','0'])],{env:nativeEnv,cwd:outside,stdio:['ignore','pipe','pipe'],windowsHide:true});
  let output='';child.stdout.on('data',b=>output+=String(b));child.stderr.on('data',b=>output+=String(b));
  try{
   const deadline=Date.now()+30000;let url:string|undefined;
   while(Date.now()<deadline){url=output.match(/http:\/\/127\.0\.0\.1:\d+\/viewer\/index\.html\?rev=\d+/)?.[0];if(url||child.exitCode!==null)break;await delay(100);}
   assert.ok(url,'native host did not listen: '+output);const base=new URL(url).origin;
   const get=async(path:string)=>{const res=await fetch(base+path,{signal:AbortSignal.timeout(20000)});assert.equal(res.status,200,path+' '+(res.ok?'':await res.clone().text()));return res;};
   const manifest=await (await get('/viewer/cad-layout.json')).json();
   assert.equal(manifest.workbook,'drawing.xlsx');assert.equal(manifest.layers.length,2);
   const resources=await buildBrowserResources(),htmlBytes=readFileSync(join(DIST,'assets','index.html'));
   if(windows){assert.ok(existsSync(notePath),'startup must write sibling CSV');assert.deepEqual(parseNotes(readFileSync(notePath,'utf8')),second.map(r=>({...r,note:''})));writeFileSync(notePath,before);}
   const expectedResources=windows?{...resources,embedded:{html:htmlBytes,psd:PSD_FIXTURE,octave:OCTAVE_FIXTURE}}:resources;
   const reference=createCoreApplication(assets,createNodeFilePort(),createDomXmlPort(),expectedResources).state.getManifest();
   assert.deepEqual(manifest,reference,'native ZIP/XML/geometry must equal Node manifest');
   const image=await get(manifest.layers[0].objects[0].image_url!);assert.equal(image.headers.get('content-type'),'image/gif');assert.deepEqual(Buffer.from(await image.arrayBuffer()),loopingGif);
   if(windows){
    assert.deepEqual(Buffer.from(await (await get('/viewer/index.html')).arrayBuffer()),htmlBytes);
    assert.deepEqual(Buffer.from(await (await get('/viewer/assets/PSD_base.svg')).arrayBuffer()),PSD_FIXTURE);
    assert.deepEqual(Buffer.from(await (await get('/viewer/assets/1-3-Octave_base.svg')).arrayBuffer()),OCTAVE_FIXTURE);
    assert.equal(existsSync(join(release,'assets')),false);
    for(const file of ['index.html','PSD_base.svg','1-3-Octave_base.svg'])writeFileSync(join(release,file),'disk resource must be ignored');
    assert.deepEqual(Buffer.from(await (await get('/viewer/index.html')).arrayBuffer()),htmlBytes);
    assert.deepEqual(Buffer.from(await (await get('/viewer/assets/PSD_base.svg')).arrayBuffer()),PSD_FIXTURE);
    assert.deepEqual(Buffer.from(await (await get('/viewer/assets/1-3-Octave_base.svg')).arrayBuffer()),OCTAVE_FIXTURE);
    for(const file of ['index.html','PSD_base.svg','1-3-Octave_base.svg'])rmSync(join(release,file));
    console.log('WSH embedded static resources match build inputs byte-for-byte; same-directory data without assets: PASS');
   }else{
    const html=readFileSync(join(assets,'index.html'),'utf8');assert.equal(await (await get('/viewer/index.html')).text(),html);
    writeFileSync(join(assets,'index.html'),html+'\n<!-- runtime asset edit -->');
    assert.equal(await (await get('/viewer/index.html')).text(),html+'\n<!-- runtime asset edit -->');
    writeFileSync(join(assets,'index.html'),html);
   }
   assert.equal(await (await get('/viewer/cad_viewer.js')).text(),resources.script);
   const cat=await (await get('/viewer/cad-svg-catalog/0/2')).json();assert.equal(cat.time_descriptions[DATE],MANUAL);assert.ok(cat.pairs[DATE].X);
   assert.equal(await (await get(cat.pairs[DATE].X.psd)).text(),'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
   const key=JSON.stringify({folder:'Z_MACHINE',match:'Z_MACHINE',timestamp:DATE,axis:'X'});
   const downloads=await (await get('/viewer/csv-files?key='+encodeURIComponent(key))).json();assert.equal(downloads.files.length,1);assert.equal(await (await get(downloads.files[0].url)).text(),'x,y\n1,2\n');
   const scenes=await (await get('/viewer/scenes.json')).json();
   assert.equal(existsSync(join(assets,'drawing.json')),false);
   const scene={name:'原生宿主场景',view:{space:'picture-bounds-normalized-v1',target:[0,0,0],offset:[0,0,2],quaternion:[0,0,0,1],up:[0,1,0],zoom:1},overlays:[{key,label:'测点',style:{color:null,lineWidth:null,lineStyle:null}}]};
   const save=await fetch(base+'/viewer/scenes.json',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:scenes.revision,scene}),signal:AbortSignal.timeout(20000)});
   assert.equal(save.status,200,await save.clone().text());const saved=await save.json();
   assert.equal(saved.scenes[0].name,scene.name);assert.equal(JSON.parse(readFileSync(join(assets,'drawing.json'),'utf8').replace(/^\uFEFF/,'')).scenes[0].name,scene.name);
   const conflict=await fetch(base+'/viewer/scenes.json',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:scenes.revision,scene})});assert.equal(conflict.status,409);
   assert.equal((await fetch(base+'/viewer/assets/drawing.xlsx')).status,404);
   const update=second.slice();update[2].note='原生 HTTP 备注';writeFileSync(notePath,serializeNotes(update));
   assert.equal((await (await get('/viewer/cad-svg-catalog/0/2')).json()).time_descriptions[DATE],'原生 HTTP 备注');
   assert.deepEqual(readFileSync(xlsx),workbook);assert.deepEqual(readdirSync(outside),[]);
   if(windows)assert.deepEqual(readdirSync(release).sort(),[name,'A_MACHINE','Z_MACHINE','drawing.xlsx','drawing.csv','drawing.json'].sort());
   // Actual WebGL browser connected directly to the native Windows service.
   if(windows){
    const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    try{
     const page=await browser.newPage({viewport:{width:1200,height:800}});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url);
     await page.waitForSelector('#fab-stage canvas');await page.waitForSelector('#subfab-stage canvas');
     await page.waitForFunction(()=>['psd-reference','octave-reference'].every(id=>{const e=document.getElementById(id) as HTMLImageElement;return e?.complete&&e.naturalWidth>0;}));
     const read=()=>page.evaluate(async()=>{const path='/viewer/cad_viewer.js';const {layers}=await import(path);const l=layers[0],group=l?.scene.children.find((c:any)=>c.userData.isWorkbookObjectGroup),texture=group?.children[0]?.material?.map;if(!texture?.isCanvasTexture)return null;const data=texture.image.getContext('2d').getImageData(0,0,1,1).data;return {r:data[0],g:data[1],version:texture.version};});
     let v=await read(),until=Date.now()+20000;while(!v&&Date.now()<until){await delay(100);v=await read();}assert.ok(v);
     const version=v.version;while(v.version===version&&Date.now()<until){await delay(100);v=(await read())!;}assert.ok(v.version>version,'native service must deliver animated GIF');assert.deepEqual(errors,[]);
    }finally{await browser.close();}
   }
  }finally{
   if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');if(windows)spawnSync(join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true});else child.kill('SIGTERM');await exited;}
  }
 }finally{rmSync(root,{recursive:true,force:true,maxRetries:15,retryDelay:200});}
});
if(!modes.length)test('native runtime test requires Windows or macOS',{skip:true},()=>{});

test('Windows double-click host uses hidden Run/WinHTTP and releases the transport when the host exits',{skip:!windows,timeout:90000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-hidden-')),temp=join(root,'tmp');
 mkdirSync(temp);
 const script=join(root,'FACInotFancy_wsh.js');
 copyFileSync(join(DIST,'FACInotFancy_wsh.js'),script);
 const source=readFileSync(script,'ascii');
 assert.ok(!/\.Exec\s*\(|\[['"]Exec['"]\]\s*\(/.test(source),'host must not call WshShell.Exec');
 assert.match(source,/WinHttp\.WinHttpRequest\.5\.1/);
 assert.match(source,/\.Run\(\s*[^,]+,\s*0\s*,\s*false\s*\)/);
 assert.ok(source.includes('-WindowStyle Hidden'));
 const exe=join(process.env.SystemRoot||'C:\\Windows','System32','wscript.exe');
 const reserve=createServer();await new Promise<void>(r=>reserve.listen(0,'127.0.0.1',r));
 const addr=reserve.address();assert.ok(addr&&typeof addr!=='string');const port=addr.port;
 await new Promise<void>((r,j)=>reserve.close(e=>e?j(e):r()));
 const env={...nativeEnv,TEMP:temp,TMP:temp,PORT:String(port)};
 const child=spawn(exe,['//B','//E:JScript',script,'--no-browser'],{cwd:root,env,stdio:'ignore',windowsHide:true});
 const base='http://127.0.0.1:'+port;
 let handshake:{port:number;control:number;token:string;pid:number}|undefined,folder:string|undefined;
 try{
  const deadline=Date.now()+35000;
  while(Date.now()<deadline){
   for(const name of readdirSync(temp)){
    const candidate=join(temp,name,'ready.json');
    if(name.startsWith('faci-http-')&&existsSync(candidate)){handshake=JSON.parse(readFileSync(candidate,'utf8'));folder=join(temp,name);break;}
   }
   if(handshake||child.exitCode!==null)break;await delay(100);
  }
  assert.ok(handshake,'hidden wscript transport did not publish readiness');
  assert.equal(handshake.port,port);
  const manifest=await fetch(base+'/viewer/cad-layout.json',{signal:AbortSignal.timeout(15000)});
  assert.equal(manifest.status,200);assert.equal((await manifest.json()).workbook,null);
  assert.equal(await (await fetch(base+'/viewer/index.html')).text(),readFileSync(join(DIST,'assets','index.html'),'utf8'));
  assert.equal(existsSync(join(root,'assets')),false);
  const denied=await fetch('http://127.0.0.1:'+handshake.control+'/stop',{method:'POST',body:'',signal:AbortSignal.timeout(10000)});
  assert.equal(denied.status,403,'control endpoint must reject unauthenticated requests');
  assert.equal((await fetch(base+'/viewer/cad-layout.json')).status,200,'unauthenticated stop must not affect service');
  // Kill only the WSH parent, not the process tree: prove the proxy self-cleans.
  const exited=once(child,'exit');child.kill();await exited;
  const until=Date.now()+35000;let stopped=false;
  while(Date.now()<until){
   try{await fetch(base+'/viewer/cad-layout.json',{signal:AbortSignal.timeout(500)});}catch{
    try{process.kill(handshake.pid,0);}catch{if(!existsSync(folder!)){stopped=true;break;}}
   }
   await delay(200);
  }
  assert.ok(stopped,'hidden PowerShell proxy or rendezvous directory survived host exit');
  console.log('wscript hidden Run + WinHTTP; unauthenticated stop rejected; parent-only shutdown cleanup: PASS');
 }finally{
  if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}
  if(handshake){try{process.kill(handshake.pid);}catch{}}
  rmSync(root,{recursive:true,force:true,maxRetries:15,retryDelay:200});
 }
});
