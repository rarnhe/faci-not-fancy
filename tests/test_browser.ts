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


test('SVG date menu is shown once, stays stable while loading, and preserves async/submenu behavior',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-date-menu-'));prepare(root);
 const {server}=await createApplication(root);
 try{
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
   const page=await browser.newPage({viewport:{width:1200,height:800}}),errors:string[]=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+addr.port+'/viewer/index.html');
   await page.waitForFunction(async()=>{
    const modulePath='/viewer/cad_viewer.js';
    const {layers}=await import(modulePath);
    return layers.length===2&&layers.every((layer:any)=>layer.hoverable.some((m:any)=>m.userData.cadObject.shape_kind==='ellipse'));
   });
   const points=await page.evaluate(async()=>{
    const modulePath='/viewer/cad_viewer.js';
    const {layers}=await import(modulePath);
    return layers.map((layer:any)=>{
     const mesh=layer.hoverable.find((m:any)=>m.userData.cadObject.shape_kind==='ellipse');
     layer.scene.updateMatrixWorld(true);layer.camera.updateMatrixWorld(true);
     const v=mesh.getWorldPosition(layer.camera.position.clone()).project(layer.camera);
     const rect=layer.renderer.domElement.getBoundingClientRect();
     return {x:rect.left+(v.x+1)*rect.width/2,y:rect.top+(1-v.y)*rect.height/2};
    });
   });
   const fab=page.locator('#fab-stage .cad-context-menu');
   const subfab=page.locator('#subfab-stage .cad-context-menu');
   const rightClick=async(index:number)=>page.mouse.click(points[index].x,points[index].y,{button:'right'});

   // A delayed empty response must not create a visible popup. The completed
   // response is inserted before the menu becomes visible exactly once.
   let releaseEmpty!:()=>void,signalEmpty!:()=>void;
   const emptyPending=new Promise<void>(r=>{releaseEmpty=r;});
   const emptyStarted=new Promise<void>(r=>{signalEmpty=r;});
   await page.route('**/viewer/cad-svg-catalog/0/*',async route=>{
    signalEmpty();await emptyPending;await route.fulfill({json:{dates:[]}});
   });
   await fab.evaluate(el=>{
    (window as any).__menuVisibilityChanges=0;
    const descriptor=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'hidden');
    if(!descriptor?.get||!descriptor.set)throw new Error('HTMLElement.hidden accessor unavailable');
    Object.defineProperty(el,'hidden',{
     configurable:true,
     get:()=>descriptor.get!.call(el),
     set:value=>{
      if(value===false)(window as any).__menuVisibilityChanges++;
      descriptor.set!.call(el,value);
     },
    });
   });
   try{
    await rightClick(0);await emptyStarted;
    assert.equal(await fab.isVisible(),false,'popup must remain hidden until catalog search completes');
    assert.equal(await fab.textContent(),'','loading must not create a visible placeholder');
    assert.equal(await fab.locator('.cad-menu-status').count(),0);
    const original=await fab.elementHandle();assert.ok(original);
    assert.equal(await fab.boundingBox(),null,'hidden popup must have no rendered geometry');
    releaseEmpty();
    await fab.getByText('无可用测试结果',{exact:true}).waitFor({state:'visible'});
    await page.waitForTimeout(30);
    assert.equal(await fab.evaluate((el,node)=>el===node,original),true,'the same menu element must be reused');
    const completed=await fab.boundingBox();assert.ok(completed&&completed.width>=148&&completed.height>=34);
    assert.equal(await page.evaluate(()=> (window as any).__menuVisibilityChanges),1,
      'the menu must become visible exactly once');
    await original.dispose();
   }finally{releaseEmpty();await page.unroute('**/viewer/cad-svg-catalog/0/*');}
   await page.keyboard.press('Escape');assert.equal(await fab.isVisible(),false);

   // HTTP failures replace the contents in place, rather than reopening.
   await page.route('**/viewer/cad-svg-catalog/0/*',route=>route.fulfill({
    status:503,contentType:'application/json',body:JSON.stringify({error:'catalog unavailable'}),
   }));
   try{
    await rightClick(0);await fab.getByText('SVG 日期查询失败：catalog unavailable',{exact:true}).waitFor();
    assert.equal(await fab.isVisible(),true);
    assert.equal(await fab.locator('.cad-menu-status').count(),1);
   }finally{await page.unroute('**/viewer/cad-svg-catalog/0/*');}
   await page.keyboard.press('Escape');

   // A real catalog result expands naturally and keeps the X/Y/Z submenu.
   await rightClick(0);
   await fab.locator('button[data-timestamp="'+DATE+'"]').waitFor({state:'visible'});
   assert.ok(await fab.locator('button[data-timestamp]').count()>=2,
     'fixture includes multiple SVG dates to exercise natural menu growth');
   const expanded=await fab.boundingBox(),stage=await page.locator('#fab-stage').boundingBox();
   assert.ok(expanded&&stage&&expanded.height>34,'multiple dates should expand the same menu');
   assert.ok(expanded.x>=stage.x&&expanded.y>=stage.y&&expanded.x+expanded.width<=stage.x+stage.width+0.5
     &&expanded.y+expanded.height<=stage.y+stage.height+0.5,'expanded menu must remain inside the stage');
   const dateButton=fab.locator('button[data-timestamp="'+DATE+'"]');
   await dateButton.click();
   assert.equal(await dateButton.getAttribute('aria-expanded'),'true');
   const axis=page.locator('#fab-stage .cad-submenu');
   await axis.waitFor({state:'visible'});
   assert.deepEqual(await axis.locator('button').allTextContents(),['X','Y','Z']);
   await page.keyboard.press('Escape');

   // A later right-click invalidates the earlier pending request globally;
   // neither popup is shown until its own lookup has completed.
   let releaseRace!:()=>void,signalFirst!:()=>void;
   const racePending=new Promise<void>(r=>{releaseRace=r;});
   const firstStarted=new Promise<void>(r=>{signalFirst=r;});
   await page.route('**/viewer/cad-svg-catalog/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.includes('/0/')){signalFirst();await racePending;await route.fulfill({json:{dates:[DATE]}});}
    else await route.fulfill({json:{dates:[]}});
   });
   try{
    await rightClick(0);await firstStarted;
    assert.equal(await fab.isVisible(),false,'first pending lookup must remain hidden');
    await rightClick(1);
    await subfab.getByText('无可用测试结果',{exact:true}).waitFor();
    assert.equal(await subfab.isVisible(),true,'second popup appears only after its result is ready');
    releaseRace();await page.waitForTimeout(50);
    assert.equal(await fab.isVisible(),false,'stale first menu must stay closed');
    assert.equal(await subfab.getByText('无可用测试结果',{exact:true}).count(),1,
      'stale response must not replace the second menu contents');
   }finally{releaseRace();await page.unroute('**/viewer/cad-svg-catalog/**');}
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});

test('calibrated reference SVG supports zoom-safe logarithmic point picking and colored labels',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-calibration-'));
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200"><rect width="300" height="200" fill="white"/><path d="M0 180 L140 15 L300 170" stroke="#ff0000" stroke-width="7" fill="none"/></svg>';
 const overlaySvg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200"><path d="M0 180 L140 15 L300 170" stroke="#ff0000" stroke-width="7" fill="none"/></svg>';
 const calibration={svg:{width:300,height:200,viewBox:[0,0,300,200]},plot:{x1:30,x2:270,y1:20,y2:180},
  axes:{x:{type:'log',min:1,max:1000,unit:'Hz'},y:{type:'log',min:0.1,max:100,unit:'μm/s'}}};
 for(const name of ['PSD_base','1-3-Octave_base']){
  writeFileSync(join(root,name+'.svg'),svg);writeFileSync(join(root,name+'.json'),JSON.stringify(calibration));
 }
 const {server}=await createApplication(root);
 try{
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
   const page=await browser.newPage({viewport:{width:1200,height:800}}),errors:string[]=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+addr.port+'/viewer/index.html');
   await page.waitForSelector('#psd-overlays .calibration-hover',{state:'attached'});
   // Simulate the recolored chart SVG overlay used by the legend selection UI.
   await page.evaluate(async(markup:string)=>{
    for(const id of ['psd-overlays','octave-overlays']){
     const image=document.createElement('img');image.className='reference-overlay-image';
     const base=document.getElementById(id==='psd-overlays'?'psd-reference':'octave-reference') as HTMLImageElement;
     image.style.width=base.style.width;image.style.height=base.style.height;
     image.src=URL.createObjectURL(new Blob([markup],{type:'image/svg+xml'}));
     document.getElementById(id)!.append(image);await image.decode();
    }
   },overlaySvg);
   await page.evaluate(()=>{document.documentElement.style.zoom='1.25';});
   const clickChart=async(key:string)=>{
    const image=page.locator('#'+key+'-reference');
    const point=await image.evaluate((el:any)=>{
     const r=el.getBoundingClientRect();
     return {x:r.left+r.width*(70/300),y:r.top+r.height*(97.5/200)};
    });
    // Dispatch on the frame to test the delegated click handler independently
    // of browser hit-testing around the transparent SVG overlay.
    await page.locator('#'+key+'-frame').evaluate((el:any,p:any)=>{
     el.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:p.x,clientY:p.y,button:0}));
    },point);
    const marker=page.locator('#'+key+'-overlays .calibration-marker').last();
    await marker.waitFor({state:'attached'});
    const text=await marker.textContent();assert.match(text||'',/^[^{}]+@[^{}]+Hz$/);
    const style=await marker.evaluate((e:any)=>({
     color:getComputedStyle(e).color,
     background:getComputedStyle(e).backgroundColor,
     transform:getComputedStyle(e).transform,
     dot:getComputedStyle(e,'::after').content,
     dotWidth:getComputedStyle(e,'::after').width
    }));
    assert.equal(style.color,'rgb(255, 0, 0)');
    assert.equal(style.background,'rgb(255, 255, 255)');
    assert.notEqual(style.dot,'none');assert.equal(style.dotWidth,'7px');
    assert.equal(await marker.evaluate((e:any)=>getComputedStyle(e).pointerEvents),'auto');
    const box=await marker.boundingBox();assert.ok(box);
    assert.ok(Math.abs(box.x+box.width/2-point.x)<2,'label center must align with click X');
    assert.ok(Math.abs(box.y+box.height-point.y)<2,'label bottom edge must align with click Y');
    await marker.click();
    await marker.waitFor({state:'detached'});
    assert.equal(await page.locator('#'+key+'-overlays .calibration-marker').count(),0,
      'clicking the label should remove its label and dot');
    return text;
   };
   const psd=await clickChart('psd'),octave=await clickChart('octave');
   assert.ok(psd&&octave,'both reference charts should create their own labels');
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});
