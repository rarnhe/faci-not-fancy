import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseNotes,serializeNotes,syncNotes,mergeNotes,notesPath} from '../src/core/notes.ts';
import {createNodeFilePort} from '../src/adapters/node-fs.ts';
import {createApplication} from '../src/hosts/node.ts';
import {gifWorkbook} from './gif_workbook_fixture.ts';

import {DATE,EARLIER,LATER,MANUAL,pair,prepare} from './notes_fixture.ts';

test('portable notes CSV preserves quoted UTF-8 remarks, deduplicates and sorts keys',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-notes-core-')),path=join(root,'drawing.csv');
 try{
  const fs=createNodeFilePort();assert.equal(notesPath(join(root,'drawing.xlsx')),path);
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

test('real XLSX discovery registers only valid paired dates and catalog reads external notes',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-notes-api-'));prepare(root);
 const workbook=readFileSync(join(root,'drawing.xlsx')),path=join(root,'drawing.csv');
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
  assert.deepEqual(readFileSync(join(root,'drawing.xlsx')),workbook);
  const bad='bad,csv';writeFileSync(path,bad);const preserved=await catalog();assert.deepEqual(preserved.time_descriptions,{});assert.equal(readFileSync(path,'utf8'),bad);
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});
