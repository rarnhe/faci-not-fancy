import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdtempSync,rmSync,writeFileSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApplication} from '../src/hosts/node.ts';
test('Chromium WebGL blank CAD with independently fitted reference images',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-browser-'));const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="white"/><path d="M0 180 L140 15 L300 170" stroke="blue" fill="none"/></svg>';
 writeFileSync(join(root,'PSD_base.svg'),svg);writeFileSync(join(root,'1-3-Octave_base.svg'),svg);
 const {server}=await createApplication(root);try{await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{const page=await browser.newPage({viewport:{width:1200,height:800}});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+addr.port+'/viewer/index.html');await page.waitForSelector('#fab-stage canvas');await page.waitForSelector('#subfab-stage canvas');await page.waitForFunction(()=>['psd-reference','octave-reference'].every(id=>{const e=document.getElementById(id) as HTMLImageElement;return e?.complete&&e.naturalWidth>0}));assert.equal(await page.title(),'','blank workspace must keep an empty document title');assert.equal(await page.locator('.cad-layer canvas').count(),2);await page.locator('#main-splitter').focus();await page.keyboard.press('ArrowRight');await page.locator('#reference-splitter').focus();await page.keyboard.press('ArrowDown');assert.deepEqual(errors,[]);
 }finally{await browser.close();}
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});

import {gifWorkbook,loopingGif,onceGif} from './gif_workbook_fixture.ts';
import {setTimeout as delay} from 'node:timers/promises';

test('real embedded GIFs animate the CAD WebGL texture and respect finite playback',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-gif-')),path=join(root,'animated.xlsx');
 writeFileSync(path,gifWorkbook());
 const {server}=await createApplication(root);
 try{
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const base='http://127.0.0.1:'+addr.port;
  const manifest=await (await fetch(base+'/viewer/cad-layout.json')).json();
  for(const [i,bytes] of [loopingGif,onceGif].entries()){
   const img=manifest.layers[i].objects[0];assert.equal(img.image_content_type,'image/gif');assert.equal(img.bounds_emu.width,7620000);assert.equal(img.bounds_emu.height,3810000);
   const response=await fetch(base+img.image_url);assert.equal(response.headers.get('content-type'),'image/gif');assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  }
  const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
   const page=await browser.newPage({viewport:{width:1200,height:800}}),errors:string[]=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'/viewer/index.html');
   await page.waitForFunction(()=>document.title==='animated');
   assert.equal(await page.title(),'animated','loaded XLSX basename should become the page title');
   const read=()=>page.evaluate(async()=>{
    const path='/viewer/cad_viewer.js';const {layers}=await import(path);
    return layers.map((l:any)=>{
     const group=l.scene.children.find((c:any)=>c.userData.isWorkbookObjectGroup);
     const mesh=group?.children[0],texture=mesh?.material?.map;
     if(!texture?.isCanvasTexture)return null;
     const ctx=texture.image.getContext('2d'),data=Array.from(ctx.getImageData(0,0,1,1).data) as number[];
     l.renderer.render(l.scene,l.camera);const gl=l.renderer.getContext(),pixel=new Uint8Array(4);gl.readPixels(Math.floor(gl.drawingBufferWidth/2),Math.floor(gl.drawingBufferHeight/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
     return {data,pixel:Array.from(pixel),version:texture.version,uuid:texture.uuid,position:l.camera.position.toArray(),target:l.controls.target.toArray(),zoom:l.camera.zoom,width:mesh.geometry.parameters.width,height:mesh.geometry.parameters.height};
    });
   });
   const color=(p:number[])=>p[0]>180&&p[1]<80?'red':p[1]>180&&p[0]<80?'green':'other';
   let first=await read();const deadline=Date.now()+15000;
   while((first.length!==2||first.some((v:any)=>!v))&&Date.now()<deadline){await delay(100);first=await read();}
   assert.equal(first.length,2);assert.ok(first.every((v:any)=>v),'GIFs must be canvas-backed textures');
   const colors=new Set<string>(),gpuColors=new Set<string>();
   const begin=Date.now();let last=first;
   while(Date.now()-begin<2500){
    last=await read();colors.add(color(last[0].data));gpuColors.add(color(last[0].pixel));await delay(80);
   }
   assert.ok(colors.has('red')&&colors.has('green'),'decoded looping GIF must show both colors: '+[...colors]);
   assert.ok(gpuColors.has('red')&&gpuColors.has('green'),'actual rendered GPU image must show both colors: '+[...gpuColors]);
   assert.equal(color(last[1].data),'green','non-looping GIF should stop on its last frame');
   assert.equal(color(last[1].pixel),'green');
   const endVersion=last[1].version;await delay(750);const end=await read();
   assert.equal(end[1].version,endVersion,'finished GIF must stop GPU uploads');
   for(let i=0;i<2;i++){
    assert.equal(end[i].uuid,first[i].uuid,'animation must not replace textures');
    assert.equal(end[i].width,first[i].width);assert.equal(end[i].height,first[i].height);
    assert.deepEqual(end[i].position,first[i].position);assert.deepEqual(end[i].target,first[i].target);assert.equal(end[i].zoom,first[i].zoom);
   }
   assert.deepEqual(errors,[]);
   renameSync(path,join(root,'renamed.xlsx'));
   await page.waitForFunction(()=>document.title==='renamed',null,{timeout:15000});
   assert.equal(await page.title(),'renamed','successful workbook auto-refresh must update the title');
  }finally{await browser.close();}
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});

import {prepare,DATE,MANUAL} from './notes_fixture.ts';
import {parseNotes,serializeNotes} from '../src/core/notes.ts';
import {readFileSync} from 'node:fs';

test('real browser displays edited CSV note and never the legacy ellipse ALT description',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-note-ui-'));prepare(root);
 const {server}=await createApplication(root);
 try{
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const path=join(root,'drawing.csv'),rows=parseNotes(readFileSync(path,'utf8'));
  rows.find(r=>r.folder==='Z_MACHINE'&&r.timestamp===DATE)!.note=MANUAL;
  writeFileSync(path,serializeNotes(rows));
  const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
   const page=await browser.newPage({viewport:{width:1200,height:800}}),errors:string[]=[];
   page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+addr.port+'/viewer/index.html');
   const point=async()=>page.evaluate(async()=>{
    const path='/viewer/cad_viewer.js';const {layers}=await import(path);const l=layers[0];
    const m=l?.hoverable.find((m:any)=>m.userData.cadObject.shape_kind==='ellipse');
    if(!m)return null;
    l.scene.updateMatrixWorld(true);l.camera.updateMatrixWorld(true);
    const v=m.getWorldPosition(l.camera.position.clone()).project(l.camera),r=l.renderer.domElement.getBoundingClientRect();
    return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2};
   });
   let xy=await point();const deadline=Date.now()+15000;
   while(!xy&&Date.now()<deadline){await delay(100);xy=await point();}
   assert.ok(xy);
   const note=page.locator('#fab-stage .cad-axis-description');
   const openDate=async()=>{
    await page.mouse.click(xy!.x,xy!.y,{button:'right'});
    await page.locator('#fab-stage .cad-context-menu button[data-timestamp="'+DATE+'"]').click({timeout:10000});
   };
   await openDate();assert.equal(await note.textContent(),MANUAL);assert.equal(await note.isVisible(),true);
   await page.keyboard.press('Escape');
   rows.find(r=>r.folder==='Z_MACHINE'&&r.timestamp===DATE)!.note='外部 CSV 已修改';
   writeFileSync(path,serializeNotes(rows));
   await openDate();assert.equal(await note.textContent(),'外部 CSV 已修改');
   await page.keyboard.press('Escape');
   rows.find(r=>r.folder==='Z_MACHINE'&&r.timestamp===DATE)!.note='';
   writeFileSync(path,serializeNotes(rows));
   await openDate();assert.equal(await note.textContent(),'');assert.equal(await note.isVisible(),false);
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});
