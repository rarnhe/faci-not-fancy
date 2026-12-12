import {payloadBytes} from '../src/shared/http-wire.ts';
import {sendResponse} from '../src/adapters/activex-http.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {performance} from 'node:perf_hooks';
import {join} from 'node:path';
import {base64,utf8,unbase64,utf8Text,crc32,sliceBytes,byteSpan,sha256} from '../src/shared/binary.ts';
import {deflateRawSync} from 'node:zlib';
import {unzipPackage} from '../src/shared/zip.ts';
import {createLazyBrowserResources} from '../src/shared/lazy-resources.ts';
import {StartupDiagnostics} from '../src/shared/performance.ts';
import {createCoreApplication} from '../src/core/application.ts';
import {createNodeFilePort} from '../src/adapters/node-fs.ts';
import {createNodeXmlPort} from '../src/adapters/node-xml.ts';
import {runHost} from '../src/core/host.ts';
import {prepare} from './notes_fixture.ts';

test('startup diagnostics report stable phase names and deferred resource costs',async()=>{
 const lines:string[]=[],diagnostics=new StartupDiagnostics('Node',true,line=>lines.push(line));
 assert.equal(await diagnostics.measureAsync('browser.bundle',async()=>23),23);
 assert.equal(diagnostics.measure('workspace.select',()=>17),17);
 diagnostics.report();
 assert.ok(lines.some(line=>line.includes('startup.total:')));
 assert.ok(lines.some(line=>line.includes('browser.bundle:')));
 assert.ok(lines.some(line=>line.includes('workspace.select:')));
 diagnostics.measureDeferred('resource.html.decode',()=>23);
 assert.ok(lines.some(line=>line.includes('resource.html.decode:')&&line.includes('(deferred)')));
});

test('native Base64 resources pass through unchanged to COM',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-lazy-assets-'));
 const sent:Array<string>=[];
 const payload={
  script:base64(utf8('export const cad=true;')),
  html:base64(utf8('<!doctype html><title></title>')),
  psd:base64(utf8('<svg id="psd"/>')),
  octave:'',
  psdJson:base64(utf8('{"axes":{"x":{"type":"log"}}}')),
  octaveJson:''
 };
 const resources=createLazyBrowserResources(payload);
 try{
  const app=createCoreApplication(root,createNodeFilePort(),createNodeXmlPort(),resources);
  const manifest=app.state.getManifest();
  assert.equal(manifest.reference_svgs.psd.available,true);
  assert.equal(manifest.reference_svgs.octave.available,false);
  assert.equal(sent.length,0);
  const request=(url:string)=>app.handle({method:'GET',url,headers:{host:'127.0.0.1'},body:[]});
  assert.equal(utf8Text(payloadBytes(request('/viewer/index.html').body)),'<!doctype html><title></title>');
  assert.equal(utf8Text(payloadBytes(request('/viewer/index.html').body)),'<!doctype html><title></title>');
  assert.equal(utf8Text(payloadBytes(request('/viewer/cad_viewer.js').body)),'export const cad=true;');
  assert.equal(utf8Text(payloadBytes(request('/viewer/cad_viewer.js').body)),'export const cad=true;');
  assert.equal(utf8Text(payloadBytes(request('/viewer/assets/PSD_base.svg').body)),'<svg id="psd"/>');
  assert.equal(utf8Text(payloadBytes(request('/viewer/assets/PSD_base.svg').body)),'<svg id="psd"/>');
  assert.equal(request('/viewer/assets/1-3-Octave_base.svg').status,404);
  assert.equal(utf8Text(payloadBytes(request('/viewer/assets/PSD_base.json').body)),'{"axes":{"x":{"type":"log"}}}');
  assert.equal(request('/viewer/assets/1-3-Octave_base.json').status,404);
  for(const [url,encoded] of [['/viewer/index.html',payload.html],['/viewer/cad_viewer.js',payload.script],['/viewer/assets/PSD_base.svg',payload.psd],['/viewer/assets/PSD_base.json',payload.psdJson]]){
   const response=request(url);assert.deepEqual(response.body,{kind:'base64',data:encoded});
   sendResponse({SendBase64(_status:number,data:string){sent.push(data);return true;}},response);
  }
  assert.deepEqual(sent,[payload.html,payload.script,payload.psd,payload.psdJson]);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('browser profiling reports only valid same-origin and bounded metrics',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-perf-browser-')),lines:string[]=[];
 try{
  const diagnostics=new StartupDiagnostics('Node',true,s=>lines.push(s));
  const app=createCoreApplication(root,createNodeFilePort(),createNodeXmlPort(),{script:''},undefined,diagnostics);
  const post=(body:unknown,origin='http://127.0.0.1')=>app.handle({method:'POST',url:'/viewer/performance',headers:{host:'127.0.0.1',origin,'content-type':'application/json'},body:utf8(JSON.stringify(body))});
  const ok=post({first_webgl_frame:130,cad_viewer_download:75,navigation_response:18});
  assert.equal(ok.status,200);
  assert.ok(lines.some(s=>s.includes('browser.first_webgl_frame: 130 ms (deferred)')));
  assert.equal(post({first_webgl_frame:1,cad_viewer_download:1,navigation_response:1},'http://evil.test').status,403);
  assert.equal(post({first_webgl_frame:-1,cad_viewer_download:1,navigation_response:1}).status,400);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('Node startup profile reports XLSX read, ZIP, parse, notes and HTTP-ready stages',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-profile-node-')),lines:string[]=[];
 try{
  prepare(root);
  const diagnostics=new StartupDiagnostics('Node',true,line=>lines.push(line));
  const out=runHost(['--profile'],{
   fs:createNodeFilePort(),xml:createNodeXmlPort(),resources:{script:''},defaultAssets:root,
   absolute:path=>path,environment(name){return name==='FACI_NO_BROWSER'?'1':'';},
   serve(_port,_handler,ready){ready(8765);},open(){},log(){},diagnostics
  });
  assert.equal(out,'OK');
  for(const phase of ['arguments.parse','workspace.select','xlsx.read','zip.unpack','zip.open','zip.entries.enumerate','zip.entry.read','zip.entry.inflate','zip.entry.decode','zip.entry.crc32','zip.entry.count','zip.bytes.compressed','zip.bytes.uncompressed','xlsx.parse','notes.sync','http.listen'])
   assert.ok(lines.some(line=>line.includes(' '+phase+':')),phase+' missing from '+lines.join('\n'));
 }finally{rmSync(root,{recursive:true,force:true});}
});

function zipFixture(name:string,content:string){
 const filename=Buffer.from(name,'utf8'),raw=Buffer.from(content,'utf8'),packed=deflateRawSync(raw),crc=crc32(raw);
 const u16=(b:Buffer,p:number,v:number)=>b.writeUInt16LE(v,p),u32=(b:Buffer,p:number,v:number)=>b.writeUInt32LE(v>>>0,p);
 const local=Buffer.alloc(30+filename.length+packed.length);u32(local,0,0x04034b50);u16(local,4,20);u16(local,6,0);u16(local,8,8);u32(local,14,crc);u32(local,18,packed.length);u32(local,22,raw.length);u16(local,26,filename.length);filename.copy(local,30);packed.copy(local,30+filename.length);
 const central=Buffer.alloc(46+filename.length);u32(central,0,0x02014b50);u16(central,4,20);u16(central,6,20);u16(central,10,8);u32(central,16,crc);u32(central,20,packed.length);u32(central,24,raw.length);u16(central,28,filename.length);u32(central,42,0);filename.copy(central,46);
 const end=Buffer.alloc(22);u32(end,0,0x06054b50);u16(end,8,1);u16(end,10,1);u32(end,12,central.length);u32(end,16,local.length);
 return Buffer.concat([local,central,end]);
}
test('ZIP profiling separates directory, member read, inflate, decode, CRC and byte counters',()=>{
 const name='xl/worksheets/sheet1.xml',content='<worksheet><sheetData><row r="1"/></sheetData></worksheet>',archive=zipFixture(name,content);
 const lines:{name:string;elapsed:number;unit?:string}[]=[];
 const profile={record(name:string,elapsed:number){lines.push({name,elapsed,unit:'ms'});},recordValue(name:string,value:number,unit:string){lines.push({name,elapsed:value,unit});}};
 const entries=unzipPackage(archive,profile);
 assert.equal(utf8Text(entries.get(name)!),content);
 const value=(key:string)=>lines.find(x=>x.name===key);
 for(const key of ['zip.open','zip.entries.enumerate','zip.entry.read','zip.entry.inflate','zip.entry.decode','zip.entry.crc32','zip.entry.count','zip.bytes.compressed','zip.bytes.uncompressed'])assert.ok(value(key),key+' missing');
 assert.equal(value('zip.entry.count')?.elapsed,1);
 assert.equal(value('zip.entry.count')?.unit,'entries');
 assert.equal(value('zip.bytes.compressed')?.elapsed,deflateRawSync(Buffer.from(content)).length);
 assert.equal(value('zip.bytes.uncompressed')?.elapsed,Buffer.byteLength(content));
 assert.equal(value('zip.bytes.compressed')?.unit,'bytes');
 assert.equal(value('zip.bytes.uncompressed')?.unit,'bytes');
});

test('byte-slice strategy benchmark compares legacy loop, Array.slice and TypedArray.subarray',()=>{
 const size=512*1024,loops=12,start=4096,end=start+size;
 const legacy=Array.from({length:size+8192},(_,i)=>i&255);
 const typed=Uint8Array.from(legacy);
 const measure=(work:()=>number)=>{const before=performance.now();let checksum=0;for(let i=0;i<loops;i++)checksum+=work();return {ms:Number((performance.now()-before).toFixed(3)),checksum};};
 const manual=measure(()=>{const out=new Array<number>(size);for(let i=0;i<size;i++)out[i]=legacy[start+i];return out[0]+out[out.length-1]+out.length;});
 const arraySlice=measure(()=>{const out=legacy.slice(start,end);return out[0]+out[out.length-1]+out.length;});
 const typedSubarray=measure(()=>{const out=typed.subarray(start,end);return out[0]+out[out.length-1]+out.length;});
 const typedSlice=measure(()=>{const out=typed.slice(start,end);return out[0]+out[out.length-1]+out.length;});
 const actualArray=measure(()=>{const out=sliceBytes(legacy,start,end);return out[0]+out[out.length-1]+out.length;});
 const actualTyped=measure(()=>{const out=sliceBytes(typed,start,end);return out[0]+out[out.length-1]+out.length;});
 assert.equal(manual.checksum,arraySlice.checksum);
 assert.equal(arraySlice.checksum,typedSubarray.checksum);
 assert.equal(typedSubarray.checksum,typedSlice.checksum);
 assert.equal(actualArray.checksum,arraySlice.checksum);
 assert.equal(actualTyped.checksum,typedSubarray.checksum);
 console.log('[FACI BENCH] byte slice ('+size+' bytes x '+loops+' iterations): manual-array='+manual.ms+' ms; Array.slice='+arraySlice.ms+' ms; Uint8Array.subarray='+typedSubarray.ms+' ms; Uint8Array.slice='+typedSlice.ms+' ms; sliceBytes(array)='+actualArray.ms+' ms; sliceBytes(typed)='+actualTyped.ms+' ms');
});

test('diagnostic-only CRC benchmark is excluded from startup total',()=>{
 const lines:string[]=[],diagnostics=new StartupDiagnostics('Node',true,line=>lines.push(line));
 diagnostics.measureDiagnostic(()=>{const until=Date.now()+25;while(Date.now()<until){};});
 diagnostics.measure('workspace.select',()=>17);
 diagnostics.report();
 const total=Number(/startup.total: ([0-9]+) ms/.exec(lines[0])?.[1]);
 assert.ok(total<25,'diagnostic-only work must not inflate startup.total: '+lines.join('\\n'));
});

test('startup total restores child-process time hidden by overlapping diagnostic work',()=>{
 const lines:string[]=[],diagnostics=new StartupDiagnostics('cscript',true,line=>lines.push(line));
 diagnostics.measureDiagnostic(()=>{const until=Date.now()+30;while(Date.now()<until){};});
 diagnostics.addConcurrentElapsedCorrection(15);
 diagnostics.report();
 const total=Number(/startup.total: ([0-9]+) ms/.exec(lines[0])?.[1]);
 assert.ok(total>=15,'concurrent child startup must remain on the startup critical path: '+lines.join('\\n'));
 assert.ok(total<30,'diagnostic-only work must remain excluded from startup total: '+lines.join('\\n'));
});

test('absolute-index byte spans respect boundaries and padding',()=>{
 for(let n=0;n<130;n++){
  const raw=Array.from({length:n+17},(_,i)=>i&127),span=byteSpan(raw,7,7+n),copy=raw.slice(7,7+n);
  assert.equal(crc32(span),crc32(copy));assert.equal(base64(span),base64(copy));assert.equal(sha256(span),sha256(copy));assert.equal(utf8Text(span),utf8Text(copy));
 }
 assert.throws(()=>utf8Text(byteSpan([0,0xc2,0xa2],1,2)),/continuation/);
});
