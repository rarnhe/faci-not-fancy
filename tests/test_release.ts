import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,copyFileSync,existsSync,writeFileSync,readFileSync,rmSync,readdirSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {buildRelease} from '../build.ts';
import {gifWorkbook,loopingGif} from './gif_workbook_fixture.ts';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const DIST=join(ROOT,'dist');

test('release build preserves local assets and excludes source, dependencies and user-data copying',async()=>{
 const marker=mkdtempSync(join(DIST,'assets','preserve-'));
 const source=mkdtempSync(join(ROOT,'src','assets','private-'));
 try{
  writeFileSync(join(marker,'scene.json'),'{"local":true}');
  writeFileSync(join(source,'secret.csv'),'private test data');
  await buildRelease();
  assert.equal(readFileSync(join(marker,'scene.json'),'utf8'),'{"local":true}');
  assert.equal(existsSync(join(DIST,'assets',source.split(/[\\/]/).at(-1)!)),false);
  for(const name of ['main.js','cad_viewer.js','index.html','package.json','faci.osascript.js','faci.cscript.js','assets/README.md'])
   assert.ok(statSync(join(DIST,name)).size>0,name);
  assert.equal(JSON.parse(readFileSync(join(DIST,'package.json'),'utf8')).type,'module');
  for(const name of ['node_modules','src','main.ts','build.ts','tests'])
   assert.equal(existsSync(join(DIST,name)),false,name);
 }finally{rmSync(marker,{recursive:true,force:true});rmSync(source,{recursive:true,force:true});}
});

test('standalone release starts outside repository with Node only and reads/writes its own assets',async()=>{
 const sandbox=mkdtempSync(join(tmpdir(),'faci-release-'));
 const release=join(sandbox,'portable app'),outside=join(sandbox,'other cwd'),assets=join(release,'assets');
 mkdirSync(assets,{recursive:true});mkdirSync(outside);
 for(const name of ['main.js','cad_viewer.js','index.html','package.json'])
  copyFileSync(join(DIST,name),join(release,name));
 copyFileSync(join(DIST,'assets','README.md'),join(assets,'README.md'));
 const workbook=gifWorkbook();
 writeFileSync(join(assets,'animated.xlsx'),workbook);
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
 writeFileSync(join(assets,'PSD_base.svg'),svg);
 writeFileSync(join(assets,'1-3-Octave_base.svg'),svg);
 mkdirSync(join(assets,'BODY'));writeFileSync(join(assets,'BODY','sample.csv'),'x,y\n1,2\n');
 assert.deepEqual(readdirSync(release).sort(),['assets','cad_viewer.js','index.html','main.js','package.json']);
 // A completely separate directory, a different cwd, no NODE_PATH, no
 // custom loaders, no npm. Detect accidental external runtime dependencies.
 const env:NodeJS.ProcessEnv={...process.env,PORT:'0',FACI_NO_BROWSER:'1',NODE_PATH:'',NODE_OPTIONS:''};
 delete env.FACI_ASSETS;
 const child=spawn(process.execPath,[join(release,'main.js')],{cwd:outside,env,stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';
 child.stdout.on('data',c=>{stdout+=String(c)});child.stderr.on('data',c=>{stderr+=String(c)});
 try{
  const deadline=Date.now()+15000;let url:string|undefined;
  while(Date.now()<deadline){
   url=stdout.match(/http:\/\/127\.0\.0\.1:\d+\/viewer\/index\.html\?rev=\d+/)?.[0];
   if(url||child.exitCode!==null)break;
   await delay(50);
  }
  assert.ok(url,'standalone server did not start: '+stdout+'\n'+stderr);
  const base=new URL(url).origin;
  const get=async(path:string)=>{const res=await fetch(base+path);assert.equal(res.status,200,path);return res;};
  assert.match(await (await get('/viewer/index.html')).text(),/cad_viewer\.js/);
  assert.ok((await (await get('/viewer/cad_viewer.js')).arrayBuffer()).byteLength>10000);
  const manifest=await (await get('/viewer/cad-layout.json')).json();
  assert.equal(manifest.workbook,'animated.xlsx');
  assert.equal(manifest.layers.length,2);assert.equal(manifest.layers[0].objects[0].image_content_type,'image/gif');
  const response=await get(manifest.layers[0].objects[0].image_url);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),loopingGif);
  assert.equal(await (await get('/viewer/assets/PSD_base.svg')).text(),svg);
  assert.equal(await (await get('/viewer/assets/BODY/sample.csv')).text(),'x,y\n1,2\n');
  assert.equal((await fetch(base+'/viewer/assets/animated.xlsx')).status,404);
  const initial=await (await get('/viewer/scenes.json')).json();
  assert.equal(existsSync(join(assets,'animated.json')),false);
  const scene={name:'Standalone',view:{space:'picture-bounds-normalized-v1',target:[0,0,0],offset:[0,0,2],quaternion:[0,0,0,1],up:[0,1,0],zoom:1},overlays:[]};
  const saved=await fetch(base+'/viewer/scenes.json',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:initial.revision,scene})});
  assert.equal(saved.status,200,await saved.clone().text());
  assert.equal(JSON.parse(readFileSync(join(assets,'animated.json'),'utf8')).scenes[0].name,'Standalone');
  assert.deepEqual(readFileSync(join(assets,'animated.xlsx')),workbook);
  assert.deepEqual(readdirSync(outside),[],'current working directory is not the asset root');
  assert.equal(stderr,'');
 }finally{
  if(child.exitCode===null&&child.signalCode===null){const closed=once(child,'exit');child.kill();await closed;}
  rmSync(sandbox,{recursive:true,force:true});
 }
});
