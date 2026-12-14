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
import {createNodeXmlPort} from '../src/adapters/node-xml.ts';
import {buildBrowserResources} from '../build.ts';
import {PSD_FIXTURE,OCTAVE_FIXTURE,buildEmbeddedFixture} from './embedded_fixture.ts';
import {chromium} from 'playwright';
import {build} from 'esbuild';
const DIST=fileURLToPath(new URL('../dist/',import.meta.url));
const windows=process.platform==='win32',mac=process.platform==='darwin';
const modes=windows?['cscript']:mac?['osascript']:[];
const nativeFiles=['WshHttpServer.dll','WshHttpServer.manifest'];
function copyNativePair(dir:string){mkdirSync(dir,{recursive:true});for(const name of nativeFiles)copyFileSync(join(DIST,name),join(dir,name));return join(dir,'WshHttpServer.manifest');}
test('adapter filenames are host-prefixed and legacy WSH support belongs to hosts',()=>{
 const adapterNames=readdirSync(new URL('../src/adapters/',import.meta.url)).filter(name=>/\.(?:ts|js)$/.test(name));
 assert.ok(adapterNames.every(name=>/^(?:activex|cocoa|node)-/.test(name)),'unexpected adapter filename: '+adapterNames.filter(name=>!/^(?:activex|cocoa|node)-/.test(name)).join(', '));
 assert.ok(existsSync(new URL('../src/hosts/wsh-legacy.js',import.meta.url)));
 assert.ok(!existsSync(new URL('../src/adapters/wsh-legacy.js',import.meta.url)));
 assert.ok(existsSync(new URL('../src/adapters/node-xml.ts',import.meta.url)));
 assert.ok(!existsSync(new URL('../src/adapters/dom-xml.ts',import.meta.url)));
});
const nativeEnv:NodeJS.ProcessEnv={...process.env,FACI_NO_BROWSER:'1',PORT:'0',PATH:windows?join(process.env.SystemRoot||'C:\\Windows','System32')+';'+(process.env.SystemRoot||'C:\\Windows'):'/usr/bin:/bin:/usr/sbin:/sbin',NODE_PATH:'',NODE_OPTIONS:''};
delete nativeEnv.FACI_ASSETS;delete nativeEnv.FACI_NODE;
for(const mode of modes)test('standalone '+mode+' runs complete native HTTP CAD with no Node in PATH or external browser assets',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-native-')),release=join(root,'portable app'),outside=join(root,'other cwd'),assets=release;
 mkdirSync(assets,{recursive:true});mkdirSync(outside);
 const name='FACInotFancy_'+mode+'.js',script=join(release,name);
 const outputDir=join(root,'fixture-build');await buildEmbeddedFixture(outputDir);copyFileSync(join(outputDir,name),script);
 if(windows)copyNativePair(release);
 const cacheBase=join(root,'local appdata');mkdirSync(cacheBase);
 const hostEnv={...nativeEnv,LOCALAPPDATA:cacheBase};
 prepare(assets);
 const workbook=gifWorkbook(true,true),xlsx=join(assets,'drawing.xlsx');writeFileSync(xlsx,workbook);
 const notePath=join(assets,'drawing.csv'),svg='<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="white"/></svg>';
 writeFileSync(join(assets,'Z_MACHINE','Z_MACHINE_'+DATE+'_+X_PSD.csv'),'x,y\n1,2\n');
 assert.deepEqual(readdirSync(release).sort(),['drawing.xlsx','A_MACHINE','Z_MACHINE',name,...(windows?nativeFiles:[])].sort());
 const executable=windows?join(process.env.SystemRoot||'C:\\Windows','System32','cscript.exe'):'/usr/bin/osascript';
 const args=windows?['//nologo','//E:JScript',script]:['-l','JavaScript',script];
 const run=(...extra:string[])=>{const r=spawnSync(executable,[...args,...extra],{env:hostEnv,cwd:outside,encoding:'utf8',timeout:60000,windowsHide:true});assert.ifError(r.error);assert.equal(r.status,0,JSON.stringify({stdout:r.stdout,stderr:r.stderr}));assert.match(r.stdout+r.stderr,/OK/);};
 try{
  run('--check');
  if(windows){
   const system=process.env.SystemRoot||'C:\\Windows';
   for(const folder of ['System32','SysWOW64']){
    const exe=join(system,folder,'cscript.exe');if(!existsSync(exe))continue;
    const r=spawnSync(exe,['//nologo','//E:JScript',script,'--check'],{env:hostEnv,cwd:outside,encoding:'utf8',timeout:60000,windowsHide:true});
    assert.ifError(r.error);assert.equal(r.status,0,folder+': '+r.stdout+' '+r.stderr);assert.match(r.stdout,/OK/);console.log(folder+' classic cscript --check: PASS');
   }
  }
  run('--sync-notes');
  if(windows)assert.deepEqual(readdirSync(cacheBase),[],'check-only and notes commands must not extract or activate native DLL');
  assert.ok(readFileSync(notePath,'utf8').startsWith('\uFEFFA_MACHINE,'),'native CSV has no header');
  const first=parseNotes(readFileSync(notePath,'utf8'));assert.deepEqual(first,[{folder:'A_MACHINE',timestamp:DATE,note:''},{folder:'Z_MACHINE',timestamp:DATE,note:''}]);
  first[1].note=MANUAL;writeFileSync(notePath,'\uFEFF文本框,时间,备注\r\n'+serializeNotes(first).slice(1));
  run('--sync-notes');assert.equal(readFileSync(notePath,'utf8'),serializeNotes(first),'native old header migration preserves notes without new keys');
  pair(assets,'Z_MACHINE',EARLIER);
  run('--sync-notes');const second=parseNotes(readFileSync(notePath,'utf8'));assert.deepEqual(second.map(r=>[r.folder,r.timestamp,r.note]),[['A_MACHINE',DATE,''],['Z_MACHINE',EARLIER,''],['Z_MACHINE',DATE,MANUAL]]);
  const before=readFileSync(notePath);run('--sync-notes');assert.deepEqual(readFileSync(notePath),before);
  rmSync(notePath); // prove normal startup creates sibling CSV too
  const child=spawn(executable,[...args,'--no-browser','--port','0','--profile'],{env:hostEnv,cwd:outside,stdio:['ignore','pipe','pipe'],windowsHide:true});
  let output='';child.stdout.on('data',b=>output+=String(b));child.stderr.on('data',b=>output+=String(b));
  try{
   const deadline=Date.now()+30000;let url:string|undefined;
   while(Date.now()<deadline){url=output.match(/http:\/\/127\.0\.0\.1:\d+\/viewer\/index\.html\?rev=\d+/)?.[0];if(url||child.exitCode!==null)break;await delay(100);}
   assert.ok(url,'native host did not listen: '+output);const base=new URL(url).origin;
   const get=async(path:string)=>{const res=await fetch(base+path,{signal:AbortSignal.timeout(20000)});assert.equal(res.status,200,path+' '+(res.ok?'':await res.clone().text()));return res;};
   const manifest=await (await get('/viewer/cad-layout.json')).json();
   assert.equal(manifest.workbook,'drawing.xlsx');assert.equal(manifest.layers.length,2);
   const resources=await buildBrowserResources(),htmlBytes=readFileSync(new URL('../assets/index.html',import.meta.url));
   {assert.ok(existsSync(notePath),'startup must write sibling CSV');assert.deepEqual(parseNotes(readFileSync(notePath,'utf8')),second.map(r=>({...r,note:''})));writeFileSync(notePath,before);}
   const expectedResources={...resources,embedded:{html:htmlBytes,psd:PSD_FIXTURE,octave:OCTAVE_FIXTURE}};
   const reference=createCoreApplication(assets,createNodeFilePort(),createNodeXmlPort(),expectedResources).state.getManifest();
   assert.deepEqual(manifest,reference,'native ZIP/XML/geometry must equal Node manifest');
   const image=await get(manifest.layers[0].objects[0].image_url!);assert.equal(image.headers.get('content-type'),'image/gif');assert.deepEqual(Buffer.from(await image.arrayBuffer()),loopingGif);
   {
    assert.deepEqual(Buffer.from(await (await get('/viewer/index.html')).arrayBuffer()),htmlBytes);
    assert.deepEqual(Buffer.from(await (await get('/viewer/assets/PSD_base.svg')).arrayBuffer()),PSD_FIXTURE);
    assert.deepEqual(Buffer.from(await (await get('/viewer/assets/1-3-Octave_base.svg')).arrayBuffer()),OCTAVE_FIXTURE);
    assert.equal(existsSync(join(release,'assets')),false);
    for(const file of ['index.html','PSD_base.svg','1-3-Octave_base.svg'])writeFileSync(join(release,file),'disk resource must be ignored');
    assert.deepEqual(Buffer.from(await (await get('/viewer/index.html')).arrayBuffer()),htmlBytes);
    assert.deepEqual(Buffer.from(await (await get('/viewer/assets/PSD_base.svg')).arrayBuffer()),PSD_FIXTURE);
    assert.deepEqual(Buffer.from(await (await get('/viewer/assets/1-3-Octave_base.svg')).arrayBuffer()),OCTAVE_FIXTURE);
    for(const file of ['index.html','PSD_base.svg','1-3-Octave_base.svg'])rmSync(join(release,file));
    console.log(mode+' embedded static resources match build inputs byte-for-byte; same-directory data without assets: PASS');
   }
   assert.equal(await (await get('/viewer/cad_viewer.js')).text(),resources.script);
   const profileHost=windows?'cscript':'JXA',phases=['startup.total','workspace.select','xlsx.read','zip.unpack','zip.open','zip.entries.enumerate','zip.entry.read','zip.entry.inflate','zip.entry.decode','zip.entry.crc32','zip.entry.count','zip.bytes.compressed','zip.bytes.uncompressed','xlsx.parse','notes.sync','http.listen','http.ready.total',...(windows?['http.com.manifest','http.com.activation','http.http_sys.bind']:[]),...['zip.crc32.bench.rounds','zip.crc32.bench.xlsx.entries','zip.crc32.bench.xlsx.bytes','zip.crc32.bench.xlsx.slicing-by-1','zip.crc32.bench.xlsx.slicing-by-4','zip.crc32.bench.xlsx.slicing-by-8','zip.crc32.bench.xlsx.unroll-by-8']];
   const profileDeadline=Date.now()+30000;
   while(Date.now()<profileDeadline&&!phases.every(phase=>output.includes('[FACI PERF] '+profileHost+' '+phase+':')))await delay(25);
   for(const phase of phases)assert.ok(output.includes('[FACI PERF] '+profileHost+' '+phase+':'),profileHost+' performance phase '+phase+' missing: '+output);
   if(windows){
    assert.ok(!output.includes('http.powershell.bootstrap'),'native HTTP profile must not report legacy PowerShell startup');
    assert.ok(output.includes('[FACI PERF] cscript http.com.manifest:'));
    assert.ok(!output.includes('http.com.extract'));
    assert.ok(output.includes('[FACI PERF] cscript http.com.activation:'));
    assert.deepEqual(readdirSync(cacheBase),[],'external COM must not extract or cache native files');
    for(const file of nativeFiles)assert.deepEqual(readFileSync(join(release,file)),readFileSync(join(DIST,file)),'auto-discovered native component must remain unchanged: '+file);
    assert.ok(output.includes('[FACI PERF] cscript http.http_sys.bind:'));
   }
   const cat=await (await get('/viewer/cad-svg-catalog/0/2')).json();assert.equal(cat.time_descriptions[DATE],MANUAL);assert.ok(cat.pairs[DATE].X);
   assert.equal(await (await get(cat.pairs[DATE].X.psd)).text(),'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
   const key=JSON.stringify({folder:'Z_MACHINE',match:'Z_MACHINE',timestamp:DATE,axis:'X'});
   const downloads=await (await get('/viewer/csv-files?key='+encodeURIComponent(key))).json();assert.equal(downloads.files.length,1);assert.equal(await (await get(downloads.files[0].url)).text(),'x,y\n1,2\n');
   const scenes=await (await get('/viewer/scenes.json')).json();
   assert.equal(existsSync(join(assets,'drawing.json')),false);
   const scene={name:'原生宿主场景',view:{space:'picture-bounds-normalized-v1',target:[0,0,0],offset:[0,0,2],quaternion:[0,0,0,1],up:[0,1,0],zoom:1},overlays:[
    {key,label:'测点',color:'#E41A1C',line:{lineWidth:2,lineStyle:'none'},
     marker:[{type:'psd',x:12.5,y:3.2e-7},{type:'octave',x:12.5,y:6.25}]}
   ]};
   const save=await fetch(base+'/viewer/scenes.json',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:scenes.revision,scene}),signal:AbortSignal.timeout(20000)});
   assert.equal(save.status,200,await save.clone().text());const saved=await save.json();
   assert.equal(saved.scenes[0].name,scene.name);
   const stored=JSON.parse(readFileSync(join(assets,'drawing.json'),'utf8').replace(/^\uFEFF/,'')).scenes[0];
   assert.equal(stored.name,scene.name);
   assert.deepEqual(stored.overlays,scene.overlays);
   const restored=await (await get('/viewer/scenes.json')).json();
   assert.deepEqual(restored.scenes[0].overlays,stored.overlays);
   assert.deepEqual(restored.pairs[key],cat.pairs[DATE].X);
   const conflict=await fetch(base+'/viewer/scenes.json',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:scenes.revision,scene})});assert.equal(conflict.status,409);
   assert.equal((await fetch(base+'/viewer/assets/drawing.xlsx')).status,404);
   const update=second.slice();update[2].note='原生 HTTP 备注';writeFileSync(notePath,serializeNotes(update));
   assert.equal((await (await get('/viewer/cad-svg-catalog/0/2')).json()).time_descriptions[DATE],'原生 HTTP 备注');
   assert.deepEqual(readFileSync(xlsx),workbook);assert.deepEqual(readdirSync(outside),[]);
   assert.deepEqual(readdirSync(release).sort(),[name,'A_MACHINE','Z_MACHINE','drawing.xlsx','drawing.csv','drawing.json',...(windows?nativeFiles:[])].sort());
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

test('Windows RegFree COM runs in-process under hidden WScript and releases HTTP.sys port without PowerShell',{skip:!windows,timeout:90000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-regfree-'));
 const script=join(root,'FACInotFancy_cscript.js');
 copyFileSync(join(DIST,'FACInotFancy_cscript.js'),script);
 copyNativePair(root);
 const cacheBase=join(root,'local-appdata');mkdirSync(cacheBase);
 const source=readFileSync(script,'ascii');
 assert.match(source,/Microsoft\.Windows\.ActCtx/);
 assert.match(source,/WshHttpServer\.Server/);
 assert.match(source,/SendBase64/);
 assert.doesNotMatch(source,/powershell\.exe|WinHttp\.WinHttpRequest|http\.powershell\.bootstrap/);
 const executable=join(process.env.SystemRoot||'C:\\\\Windows','System32','wscript.exe');
 const reserve=createServer();await new Promise<void>(r=>reserve.listen(0,'127.0.0.1',r));
 const addr=reserve.address();assert.ok(addr&&typeof addr!=='string');const port=addr.port;
 await new Promise<void>((resolve,reject)=>reserve.close(e=>e?reject(e):resolve()));
 const base='http://127.0.0.1:'+port;
 const env={...nativeEnv,PORT:String(port),LOCALAPPDATA:cacheBase};
 const child=spawn(executable,['//B','//E:JScript',script,'--no-browser'],{cwd:root,env,stdio:'ignore',windowsHide:true});
 try{
  let listening=false;
  const until=Date.now()+35000;
  while(Date.now()<until&&child.exitCode===null){
   try{const r=await fetch(base+'/viewer/cad-layout.json',{signal:AbortSignal.timeout(800)});
    if(r.status===200){listening=true;break;}
   }catch{}
   await delay(100);
  }
  assert.ok(listening,'in-process COM HTTP.sys did not start on the requested loopback port');
  const html=await fetch(base+'/viewer/index.html');
  assert.equal(html.status,200);
  assert.equal(html.headers.get('x-content-type-options'),'nosniff');
  assert.equal(html.headers.get('cache-control'),'no-store');
  const redirect=await fetch(base+'/',{redirect:'manual'});
  assert.equal(redirect.status,302);
  assert.equal(redirect.headers.get('location'),'/viewer/index.html');
  const invalid=await fetch(base+'/stop',{method:'POST',body:''});
  assert.equal(invalid.status,405,'unrecognized POST must not stop the host');
  assert.equal((await fetch(base+'/viewer/cad-layout.json')).status,200);
  const exited=once(child,'exit');child.kill();await exited;
  const rebind=createServer();
  try{await new Promise<void>((resolve,reject)=>{
   rebind.once('error',reject);rebind.listen(port,'127.0.0.1',resolve);
  });}finally{await new Promise<void>(r=>rebind.close(()=>r()));}
  assert.deepEqual(readdirSync(cacheBase),[]);
  const dll=join(root,'WshHttpServer.dll'),manifest=join(root,'WshHttpServer.manifest');
  const originalDll=readFileSync(dll),originalManifest=readFileSync(manifest);
  const second=spawn(executable,['//B','//E:JScript',script,'--no-browser'],{cwd:root,env,stdio:'ignore',windowsHide:true});
  try{
   let warm=false;const deadline=Date.now()+30000;
   while(Date.now()<deadline&&second.exitCode===null){
    try{if((await fetch(base+'/viewer/cad-layout.json',{signal:AbortSignal.timeout(800)})).status===200){warm=true;break;}}catch{}
    await delay(100);
   }
   assert.ok(warm,'external native pair must support restarting');
   assert.deepEqual(readdirSync(cacheBase),[],'no runtime extraction or native cache');
   assert.deepEqual(readFileSync(dll),originalDll);
   assert.deepEqual(readFileSync(manifest),originalManifest);
  }finally{if(second.exitCode===null&&second.signalCode===null){const exited=once(second,'exit');second.kill();await exited;}}
  // Explicit paths remain supported; automatic discovery is covered by the
  // real server launch above. Missing and mismatched components fail closed.
  const cscript=join(process.env.SystemRoot||'C:/Windows','System32','cscript.exe');
  const reject=(args:string[],message:RegExp)=>{
   const r=spawnSync(cscript,['//nologo','//E:JScript',script,...args,'--no-browser'],{cwd:root,env,encoding:'utf8',timeout:15000,windowsHide:true});
   assert.ifError(r.error);assert.notEqual(r.status,0);assert.match(r.stdout+r.stderr,message);
  };
  reject([join(root,'missing.manifest')],/HTTP manifest not found/);
  const noManifest=join(root,'without manifest');mkdirSync(noManifest);
  const noManifestScript=join(noManifest,'FACInotFancy_cscript.js');copyFileSync(script,noManifestScript);
  const missing=spawnSync(cscript,['//nologo','//E:JScript',noManifestScript,'--no-browser'],{cwd:root,env,encoding:'utf8',timeout:15000,windowsHide:true});
  assert.ifError(missing.error);assert.notEqual(missing.status,0);assert.match(missing.stdout+missing.stderr,/No \.manifest file found beside FACInotFancy_cscript\.js/);
  const bad=join(root,'bad native');mkdirSync(bad);const badManifest=join(bad,'WshHttpServer.manifest');
  writeFileSync(badManifest,originalManifest);
  reject([badManifest],/HTTP DLL not found/);
  copyFileSync(dll,join(bad,'WshHttpServer.dll'));
  writeFileSync(badManifest,originalManifest.toString('utf8').replace('amd64','x86'));
  reject([badManifest],/Invalid x64 WshHttpServer manifest identity/);
  console.log('WScript RegFree HTTP.sys external components, secure response headers, redirect, port cleanup, restart and invalid manifest rejection: PASS');
 }finally{
  if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}
  rmSync(root,{recursive:true,force:true,maxRetries:15,retryDelay:200});
 }
});

test('real macOS NSXMLDocument adapter preserves OOXML DOM semantics and rejects unsafe XML',{skip:!mac,timeout:60000},async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-cocoa-xml-')),script=join(root,'xml-probe.js');
 const valid=[
  // NSXMLDocument omits standalone whitespace-only nodes; this mixed-content run checks meaningful surrounding whitespace.
  '<?xml version="1.0" encoding="UTF-8"?><r:root xmlns:r="urn:root" xmlns:a="urn:a" xmlns:b="urn:b" a:id="R1" b:id="R2" empty="" plain="中文 &amp; &#x1F600;"><a:t xml:space="preserve">  甲&amp;乙<![CDATA[ <丙> ]]><b:n>内</b:n><!-- ignore --> 尾  </a:t><a:empty/></r:root>',
  '\uFEFF<?xml version="1.0"?><root xmlns="urn:test"><child/><t>line1\r\nline2\t结束</t><?ignored text?></root>',
  '<root xmlns:xi="http://www.w3.org/2001/XInclude"><xi:include href="file:///etc/passwd" parse="text"/></root>'
 ];
 // Avoid feeding malformed non-DTD XML to NSXMLDocument: some malformed inputs crash the native parser instead of returning NSError.
 const invalid=['<!DOCTYPE r SYSTEM "file:///etc/passwd"><r/>','<!DOCTYPE r [<!ENTITY leak SYSTEM "file:///etc/passwd">]><r>&leak;</r>','<!DOCTYPE r [<!ENTITY a "x"><!ENTITY b "&a;&a;">]><r>&b;</r>',''];
 const names=['a:id','b:id','id','empty','plain','xml:space','href','parse','missing'];
 // Use only the DOM subset consumed by the OOXML parser; Foundation
 // separates xmlns declarations, whereas xmldom includes them in attributes.
 const projection=(n:any):any=>({nodeType:n.nodeType,localName:n.localName,textContent:n.textContent,
  attributes:Array.from(n.attributes as ArrayLike<any>).filter(a=>a.namespaceURI!=='http://www.w3.org/2000/xmlns/').map(a=>({localName:a.localName,value:a.value})),
  values:names.map(k=>[k,n.hasAttribute(k),n.hasAttribute(k)?n.getAttribute(k):null]),
  children:Array.from(n.childNodes as ArrayLike<any>).filter(c=>c.nodeType===1).map(projection)});
 const expected=valid.map(s=>projection(createNodeXmlPort().parse(s)));
 try{
  await build({stdin:{contents:"import {createCocoaXmlPort} from './src/adapters/cocoa-xml.ts';\n"+
   "const inputs="+JSON.stringify([...valid,...invalid])+",names="+JSON.stringify(names)+";\n"+
   "const projection="+projection.toString()+";\n"+
   "export function run(argv){const port=createCocoaXmlPort();try{return JSON.stringify({ok:true,value:projection(port.parse(inputs[Number(argv[0])]))});}catch(e){return JSON.stringify({ok:false,error:String(e)});}}",
   resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'js'},
   bundle:true,platform:'neutral',format:'iife',globalName:'Probe',target:'es2020',outfile:script,footer:{js:'function run(argv){return Probe.run(argv);}'}});
  for(let i=0;i<valid.length+invalid.length;i++){
   const r=spawnSync('/usr/bin/osascript',['-l','JavaScript',script,String(i)],{env:nativeEnv,cwd:root,encoding:'utf8',timeout:10000});
   assert.ifError(r.error);
   assert.equal(r.status,0,'XML sample '+i+' exited with signal '+r.signal+': '+r.stdout+'\n'+r.stderr);
   const actual=JSON.parse(r.stdout);
   if(i<valid.length){assert.equal(actual.ok,true,'valid XML sample '+i+': '+actual.error);assert.deepEqual(actual.value,expected[i],'valid XML sample '+i);}
   else assert.equal(actual.ok,false,'invalid XML sample '+i+' was accepted');
   console.log('NSXMLDocument sample '+i+': PASS');
  }
  console.log('NSXMLDocument: qualified/local names, ordered attributes, UTF-8, mixed text, CDATA, whitespace, XInclude disabled, DTD and malformed XML rejection: PASS');
 }finally{rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
