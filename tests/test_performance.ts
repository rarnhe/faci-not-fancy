import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {base64,utf8,unbase64,utf8Text} from '../src/shared/binary.ts';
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

test('native Base64 resources decode only on first matching HTTP request and are memoized',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-lazy-assets-'));
 const decoded:string[]=[],measurements:string[]=[];
 const payload={
  script:base64(utf8('export const cad=true;')),
  html:base64(utf8('<!doctype html><title></title>')),
  psd:base64(utf8('<svg id="psd"/>')),
  octave:''
 };
 const resources=createLazyBrowserResources(payload,encoded=>{decoded.push(encoded);return unbase64(encoded);},utf8Text,
  (name,work)=>{measurements.push(name);return work();});
 try{
  const app=createCoreApplication(root,createNodeFilePort(),createNodeXmlPort(),resources);
  const manifest=app.state.getManifest();
  assert.equal(manifest.reference_svgs.psd.available,true);
  assert.equal(manifest.reference_svgs.octave.available,false);
  assert.deepEqual(decoded,[],'manifest creation must not decode any Base64 resource');
  const request=(url:string)=>app.handle({method:'GET',url,headers:{host:'127.0.0.1'},body:[]});
  assert.equal(utf8Text(request('/viewer/index.html').body),'<!doctype html><title></title>');
  assert.equal(utf8Text(request('/viewer/index.html').body),'<!doctype html><title></title>');
  assert.equal(utf8Text(request('/viewer/cad_viewer.js').body),'export const cad=true;');
  assert.equal(utf8Text(request('/viewer/cad_viewer.js').body),'export const cad=true;');
  assert.equal(utf8Text(request('/viewer/assets/PSD_base.svg').body),'<svg id="psd"/>');
  assert.equal(utf8Text(request('/viewer/assets/PSD_base.svg').body),'<svg id="psd"/>');
  assert.equal(request('/viewer/assets/1-3-Octave_base.svg').status,404);
  assert.equal(decoded.length,3,'HTML, browser JS and PSD should each decode once');
  assert.deepEqual(measurements,['resource.html.decode','resource.browser_js.decode','resource.psd_svg.decode']);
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
  for(const phase of ['arguments.parse','workspace.select','xlsx.read','zip.unpack','xlsx.parse','notes.sync','http.listen'])
   assert.ok(lines.some(line=>line.includes(' '+phase+':')),phase+' missing from '+lines.join('\n'));
 }finally{rmSync(root,{recursive:true,force:true});}
});
