import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,statSync,realpathSync,cpSync,copyFileSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {parseNotes,serializeNotes,syncNotes,mergeNotes,notesPath} from '../src/core/notes.ts';
import {createNodeFilePort} from '../src/adapters/node-fs.ts';
import {createApplication} from '../src/hosts/node.ts';
import {gifPresentation} from './gif_presentation_fixture.ts';

import {DATE,EARLIER,LATER,MANUAL,pair,prepare} from './notes_fixture.ts';

test('portable notes CSV preserves quoted UTF-8 remarks, deduplicates and sorts keys',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-notes-core-')),path=join(root,'drawing.csv');
 try{
  const fs=createNodeFilePort();assert.equal(notesPath(join(root,'drawing.pptx')),path);
  assert.deepEqual(syncNotes(fs,path,[]),[]);assert.equal(existsSync(path),false);
  const existing=[{folder:'Z_MACHINE',timestamp:DATE,note:MANUAL}];
  writeFileSync(path,'\uFEFF文本框,时间,备注\r\n'+serializeNotes(existing).slice(1));
  syncNotes(fs,path,[{folder:'Z_MACHINE',timestamp:DATE}]);
  assert.equal(readFileSync(path,'utf8'),serializeNotes(existing));
  assert.ok(readFileSync(path,'utf8').startsWith('\uFEFFZ_MACHINE,'));
  assert.deepEqual(parseNotes(readFileSync(path,'utf8')),existing);
  const old=statSync(path).mtimeMs;
  syncNotes(fs,path,[{folder:'Z_MACHINE',timestamp:DATE}]);assert.equal(statSync(path).mtimeMs,old);
  const rows=syncNotes(fs,path,[{folder:'Z_MACHINE',timestamp:EARLIER},{folder:'A_MACHINE',timestamp:DATE},{folder:'Z_MACHINE',timestamp:DATE}]);
  assert.deepEqual(rows.map(r=>[r.folder,r.timestamp,r.note]),[['A_MACHINE',DATE,''],['Z_MACHINE',EARLIER,''],['Z_MACHINE',DATE,MANUAL]]);
  assert.deepEqual(parseNotes(readFileSync(path,'utf8')),rows);
  assert.throws(()=>mergeNotes([],[{folder:'Z_MACHINE',timestamp:'20260230000000'}]));
  const bad='文本框,时间,备注\nZ_MACHINE,'+DATE+',a\nZ_MACHINE,'+DATE+',b\n';
  writeFileSync(path,bad);assert.throws(()=>syncNotes(fs,path,[{folder:'A_MACHINE',timestamp:DATE}]));assert.equal(readFileSync(path,'utf8'),bad);
  assert.throws(()=>parseNotes('Z_MACHINE,'+DATE+',"unclosed'));
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('real PPTX discovery registers only valid paired dates and catalog reads external notes',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-notes-api-'));prepare(root);
 const workbook=readFileSync(join(root,'drawing.pptx')),path=join(root,'drawing.csv');
 const {server,state}=await createApplication(root);
 try{
  assert.ok(readFileSync(path,'utf8').startsWith('\uFEFFA_MACHINE,'));
  const initial=parseNotes(readFileSync(path,'utf8'));
  assert.deepEqual(initial,[{folder:'A_MACHINE',timestamp:DATE,note:''},{folder:'Z_MACHINE',timestamp:DATE,note:''}]);
  assert.equal(state.sheets[0].objects[2].alt_text,undefined);
  assert.equal('time_descriptions' in state.sheets[0].objects[2],false);
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const a=server.address();assert.ok(a&&typeof a!=='string');const base='http://127.0.0.1:'+a.port;
  const catalog=async()=>{const response=await fetch(base+'/viewer/cad-svg-catalog/0/2');assert.equal(response.status,200);return response.json();};
  const first=await catalog();assert.deepEqual(first.time_descriptions,{});assert.ok(first.pairs[DATE].X&&first.pairs[DATE].Y);
  initial[1].note=MANUAL;writeFileSync(path,serializeNotes(initial));
  const edited=await catalog();assert.equal(edited.time_descriptions[DATE],MANUAL);
  pair(root,'Z_MACHINE',EARLIER,'Z');const updated=await catalog();assert.ok(updated.pairs[EARLIER].Z);
  assert.deepEqual(parseNotes(readFileSync(path,'utf8')).map(r=>[r.folder,r.timestamp,r.note]),[['A_MACHINE',DATE,''],['Z_MACHINE',EARLIER,''],['Z_MACHINE',DATE,MANUAL]]);
  assert.deepEqual(readFileSync(join(root,'drawing.pptx')),workbook);
  const bad='bad,csv';writeFileSync(path,bad);const preserved=await catalog();assert.deepEqual(preserved.time_descriptions,{});assert.equal(readFileSync(path,'utf8'),bad);
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});

test('real Node entry creates headerless CSV in repository-root assets before browser opens', {timeout:45000}, async()=>{
 const repo=fileURLToPath(new URL('../',import.meta.url)),root=mkdtempSync(join(tmpdir(),'faci-node-root-'));
 const project=join(realpathSync(root),'project'),outside=join(realpathSync(root),'other cwd'),assets=join(project,'assets');
 mkdirSync(assets,{recursive:true});mkdirSync(outside);
 // Isolated copy of sources; never touch the developer's actual engineering files.
 cpSync(join(repo,'src'),join(project,'src'),{recursive:true,filter:p=>p!==join(repo,'src','assets')});
 for(const name of ['build.ts','package.json'])copyFileSync(join(repo,name),join(project,name));
 copyFileSync(join(repo,'assets','index.html'),join(assets,'index.html'));
 symlinkSync(join(repo,'node_modules'),join(project,'node_modules'),process.platform==='win32'?'junction':'dir');
 prepare(assets);
 const path=join(assets,'drawing.csv'),entry=join(project,'src','hosts','node.ts');
 const env:NodeJS.ProcessEnv={...process.env,FACI_NO_BROWSER:'1',PORT:'0'};delete env.FACI_ASSETS;
 const child=spawn(process.execPath,[entry],{env,cwd:outside,stdio:['ignore','pipe','pipe'],windowsHide:true});
 let output='';child.stdout.on('data',d=>output+=String(d));child.stderr.on('data',d=>output+=String(d));
 try{
  const deadline=Date.now()+30000;let url:string|undefined;
  while(Date.now()<deadline){
   url=output.match(/http:\/\/127\.0\.0\.1:\d+\/viewer\/index\.html\?rev=\d+/)?.[0];
   if(url||child.exitCode!==null||child.signalCode!==null)break;await delay(100);
  }
  assert.ok(url,'real Node host startup failed (exit '+child.exitCode+', signal '+child.signalCode+'): '+output);
  assert.ok(existsSync(path),'startup must generate notes before any HTTP request');
  assert.equal(readFileSync(path,'utf8'),'\uFEFFA_MACHINE,'+DATE+',\r\nZ_MACHINE,'+DATE+',\r\n');
  assert.equal(existsSync(join(project,'src','assets','drawing.csv')),false);
  const manifest=await fetch(new URL('/viewer/cad-layout.json',url));assert.equal(manifest.status,200);assert.equal((await manifest.json()).workbook,'drawing.pptx');
  const html=await fetch(url);assert.equal(html.status,200);assert.equal(await html.text(),readFileSync(join(assets,'index.html'),'utf8'));
  console.log('Node CLI root assets startup CSV (headerless) before first browser request: PASS');
 }finally{
  if(child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill();await done;}
  rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});
 }
});
