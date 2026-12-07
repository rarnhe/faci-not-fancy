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
for(const mode of modes)test('standalone '+mode+' runs complete native HTTP CAD with no Node in PATH or sibling files',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-native-')),release=join(root,'portable app'),outside=join(root,'other cwd'),assets=release;
 mkdirSync(assets,{recursive:true});mkdirSync(outside);
 const name='FACInotFancy_'+mode+'.js',script=join(release,name);
 const outputDir=join(root,'fixture-build');await buildEmbeddedFixture(outputDir);copyFileSync(join(outputDir,name),script);
 prepare(assets);
 const workbook=gifWorkbook(true,true),xlsx=join(assets,'drawing.xlsx');writeFileSync(xlsx,workbook);
 const notePath=join(assets,'drawing.csv'),svg='<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="white"/></svg>';
 writeFileSync(join(assets,'Z_MACHINE','Z_MACHINE_'+DATE+'_+X_PSD.csv'),'x,y\n1,2\n');
 assert.deepEqual(readdirSync(release).sort(),['drawing.xlsx','A_MACHINE','Z_MACHINE',name].sort());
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
  rmSync(notePath); // prove normal startup creates sibling CSV too
  const child=spawn(executable,[...args,'--no-browser','--port','0','--profile'],{env:nativeEnv,cwd:outside,stdio:['ignore','pipe','pipe'],windowsHide:true});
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
   const profileHost=windows?'cscript':'JXA',phases=['startup.total','workspace.select','xlsx.read','zip.unpack','zip.open','zip.entries.enumerate','zip.entry.read','zip.entry.inflate','zip.entry.decode','zip.entry.crc32','zip.entry.count','zip.bytes.compressed','zip.bytes.uncompressed','xlsx.parse','notes.sync','http.listen','http.ready.total','resource.html.decode','resource.psd_svg.decode','resource.octave_svg.decode','resource.browser_js.decode',...(windows?['http.process.launch','http.process.first_instruction','http.prepare.wall','http.prepare.elapsed','http.ready.detect.wall','http.ready.detect','http.ready.wait','http.ready.overlap.correction','http.ready.handshake.read','http.ready.polls','http.powershell.bootstrap','http.listener.create','http.public.construct','http.public.start','http.control.construct','http.control.start']:[]),...['zip.crc32.bench.rounds','zip.crc32.bench.xlsx.entries','zip.crc32.bench.xlsx.bytes','zip.crc32.bench.xlsx.baseline','zip.crc32.bench.xlsx.slicing-by-4','zip.crc32.bench.xlsx.slicing-by-8','zip.crc32.bench.xlsx.unroll-by-8']];
   const profileDeadline=Date.now()+30000;
   while(Date.now()<profileDeadline&&!phases.every(phase=>output.includes('[FACI PERF] '+profileHost+' '+phase+':')))await delay(25);
   for(const phase of phases)assert.ok(output.includes('[FACI PERF] '+profileHost+' '+phase+':'),profileHost+' performance phase '+phase+' missing: '+output);
   if(windows){
    const metric=(name:string)=>{
     const line=output.split('\n').find(value=>value.startsWith('[FACI PERF] cscript '+name+': '));
     assert.ok(line,'missing numeric HTTP metric '+name);
     return Number(line!.slice(('[FACI PERF] cscript '+name+': ').length).split(' ')[0]);
    };
    const prepareWall=metric('http.prepare.wall'),prepareElapsed=metric('http.prepare.elapsed');
    const readyWall=metric('http.ready.detect.wall'),readyEffective=metric('http.ready.detect');
    const readyWait=metric('http.ready.wait'),firstInstruction=metric('http.process.first_instruction');
    const bootstrap=metric('http.powershell.bootstrap'),startupTotal=metric('startup.total');
    const correction=metric('http.ready.overlap.correction');
    assert.ok(prepareWall>=prepareElapsed,'diagnostic-only work must not inflate effective host preparation');
    assert.ok(Math.abs(readyWall-(prepareWall+readyWait))<=2,'wall readiness must equal host preparation wall time plus actual blocking wait');
    assert.ok(Math.abs(readyEffective-Math.max(prepareElapsed,firstInstruction+bootstrap))<=2,'effective readiness must follow the parallel critical path');
    assert.ok(readyWall>=readyEffective,'wall readiness must include or exceed the diagnostic-adjusted critical path');
    assert.ok(Math.abs(correction-Math.max(0,readyEffective-(prepareElapsed+readyWait)))<=2,'startup correction must restore only child startup not already covered by host preparation and actual wait');
    assert.ok(startupTotal+2>=readyEffective,'startup.total must include the effective HTTP startup critical path');
   }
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
   assert.deepEqual(readdirSync(release).sort(),[name,'A_MACHINE','Z_MACHINE','drawing.xlsx','drawing.csv','drawing.json'].sort());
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
 const script=join(root,'FACInotFancy_cscript.js');
 copyFileSync(join(DIST,'FACInotFancy_cscript.js'),script);
 const source=readFileSync(script,'ascii');
 assert.ok(!/\.Exec\s*\(|\[['"]Exec['"]\]\s*\(/.test(source),'host must not call WshShell.Exec');
 assert.match(source,/WinHttp\.WinHttpRequest\.5\.1/);
 assert.ok(!source.includes('Get-CimInstance'),'HTTP helper must not issue a WMI/CIM startup query');
 assert.ok(source.includes('powershell_bootstrap_ms'),'HTTP helper must publish PowerShell startup timing');
 for(const field of ['public_construct_ms','public_start_ms','control_construct_ms','control_start_ms'])assert.ok(source.includes(field),'HTTP helper must publish '+field);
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
  assert.equal(await (await fetch(base+'/viewer/index.html')).text(),readFileSync(new URL('../assets/index.html',import.meta.url),'utf8'));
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
