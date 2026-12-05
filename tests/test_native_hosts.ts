import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseNotes,serializeNotes} from '../src/core/notes.ts';
import {DATE,EARLIER,MANUAL,pair,prepare} from './notes_fixture.ts';
const DIST=fileURLToPath(new URL('../dist/',import.meta.url));
test('native host executes real workspace discovery and native UTF-8 CSV replacement',{skip:process.platform!=='darwin'&&process.platform!=='win32'},()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-native-')),assets=join(root,'工程 data');
 mkdirSync(assets);prepare(assets);
 const path=join(assets,'drawing.csv');
 try{
  const cmd=process.platform==='darwin'?'/usr/bin/osascript':'cscript.exe';
  const prefix=process.platform==='darwin'?['-l','JavaScript',join(DIST,'faci.osascript.js')]:['//nologo','//E:JScript',join(DIST,'faci.cscript.js')];
  const run=(...args:string[])=>{
   const r=spawnSync(cmd,[...prefix,'--assets',assets,'--node',process.execPath,...args],{encoding:'utf8',timeout:60000,windowsHide:true,cwd:root});
   assert.ifError(r.error);assert.equal(r.status,0,JSON.stringify({stdout:r.stdout,stderr:r.stderr}));assert.match(r.stdout,/OK/);
  };
  run('--check');
  run('--sync-notes');
  const first=parseNotes(readFileSync(path,'utf8'));
  assert.deepEqual(first,[{folder:'A_MACHINE',timestamp:DATE,note:''},{folder:'Z_MACHINE',timestamp:DATE,note:''}]);
  first[1].note=MANUAL;writeFileSync(path,serializeNotes(first));pair(assets,'Z_MACHINE',EARLIER);
  run('--sync-notes');
  const second=parseNotes(readFileSync(path,'utf8'));
  assert.deepEqual(second.map(r=>[r.folder,r.timestamp,r.note]),[['A_MACHINE',DATE,''],['Z_MACHINE',EARLIER,''],['Z_MACHINE',DATE,MANUAL]]);
  const before=readFileSync(path);run('--sync-notes');assert.deepEqual(readFileSync(path),before);
 }finally{rmSync(root,{recursive:true,force:true});}
});
