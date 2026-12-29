import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,type Page} from 'playwright';
import {mkdtempSync,rmSync,writeFileSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApplication} from '../src/hosts/node.ts';
const instructions='滚轮缩放·右键拖动平移·左键拖动旋转';
async function checkToolbar(page:Page,label:string,project?:string){
 const {items,center,folder}=await page.evaluate(()=>{
  const pane=document.getElementById('cad-pane')!.getBoundingClientRect();
  const items=Array.from(document.querySelectorAll('#cad-toolbar > button,#cad-operation-label'),el=>{
   const {left,right,top,height}=el.getBoundingClientRect();
   return {left,right,top,height,text:el.textContent?.trim()};
  });
  const button=document.getElementById('open-project');
  const icon=button?.querySelector('svg');
  return {items,center:(pane.left+pane.right)/2,folder:button&&[button.title,button.getAttribute('aria-label'),icon?.getAttribute('stroke'),icon?.getAttribute('fill')]};
 });
 assert.deepEqual(items.map(x=>x.text),project?['↺','',label,'☆']:['↺',label,'☆']);
 assert.deepEqual(folder,project?[project,project,'currentColor','none']:null);
 assert.ok(items.every((x,i)=>x.height===36&&x.top===items[0].top&&(!i||x.left>items[i-1].right)));
 const save=items[items.length-1],picker=items[items.length-2];
 assert.equal(save.left-picker.right,6);
 assert.equal(await page.locator('#scene-tree-window,#scene-list-trigger').count(),0);
 assert.ok(Math.abs((items[0].left+items[items.length-1].right)/2-center)<0.1);
}

test('Chromium WebGL blank CAD ignores root references',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-browser-'));const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="white"/><path d="M0 180 L140 15 L300 170" stroke="blue" fill="none"/></svg>';
 writeFileSync(join(root,'PSD_base.svg'),svg);writeFileSync(join(root,'1-3-Octave_base.svg'),svg);
 const {server}=await createApplication(root);try{await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{const page=await browser.newPage({viewport:{width:1200,height:800}});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+addr.port+'/viewer/index.html');await page.waitForSelector('#fab-stage canvas');await page.waitForSelector('#subfab-stage canvas');assert.equal(await page.locator('.reference-frame img[src]').count(),0);assert.equal(await page.title(),'','blank workspace must keep an empty document title');assert.equal(await page.locator('.cad-layer canvas').count(),2);await page.locator('#main-splitter').focus();await page.keyboard.press('ArrowRight');await page.locator('#reference-splitter').focus();await page.keyboard.press('ArrowDown');assert.deepEqual(errors,[]);
 }finally{await browser.close();}
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});

import {gifPresentation,loopingGif,onceGif,presentationParts,zip} from './gif_presentation_fixture.ts';
import {setTimeout as delay} from 'node:timers/promises';

test('real embedded GIFs animate the CAD WebGL texture and respect finite playback',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-gif-')),path=join(root,'animated.pptx');
 writeFileSync(path,gifPresentation());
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
   assert.equal(await page.title(),'animated','loaded PPTX basename should become the page title');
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
   writeFileSync(path,zip(presentationParts(false,true)));
   for(const mode of ['refresh','initial']){
    if(mode==='initial')await page.reload();
    await page.evaluate(async()=>{
     const modulePath='/viewer/cad_viewer.js';
     const {layers}=await import(modulePath);
     const deadline=Date.now()+15000;
     while(layers.length!==2||layers.some((l:any)=>l.images.length!==2)){
      if(Date.now()>deadline)throw Error('Timed out waiting for both pairs of background images');
      await new Promise(resolve=>setTimeout(resolve,100));
     }
    });
    const tiles=await page.evaluate(async()=>{
     const modulePath='/viewer/cad_viewer.js';
     const {layers}=await import(modulePath);
     return layers.map((l:any)=>l.scene.children.filter((c:any)=>c.userData.isWorkbookObjectGroup)
      .map((g:any)=>[g.position.x,g.children[0].geometry.parameters.width,g.children[0].material.map.uuid]));
    });
    for(const layer of tiles){
     assert.deepEqual(layer.map((tile:any)=>tile.slice(0,2)),[[600,400],[200,400]]);
     assert.notEqual(layer[0][2],layer[1][2]);
    }
   }
   renameSync(path,join(root,'renamed.pptx'));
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

// Use SwiftShader for WebGL only. Compositing the entire browser via software
// ANGLE competes with Playwright input on Windows runners during long interactions.
const launchCharts=()=>chromium.launch({headless:true,args:[
 '--enable-webgl','--enable-unsafe-swiftshader','--use-gl=angle',
 '--use-angle=swiftshader-webgl','--disable-gpu-compositing','--disable-gpu-rasterization'
]});

test('SVG markers follow the picked legend across zoom, recoloring, removal and scene reload',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-markers-'));
 prepare(root);
 const svg=(body:string)=>'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="10 20 300 200"><g transform="translate(10 20)">'+body+'</g></svg>';
 for(const suffix of ['PSD','1-3-Octave']){
  const base=join(root,'Z_MACHINE',suffix+'_base');
  writeFileSync(base+'.svg',svg('<rect width="300" height="200" fill="white"/><path d="M30 65 H270" stroke="red"/>'));
  const axes=suffix==='PSD'
   ?{x:{type:'log',min:1,max:1000,unit:'Hz'},y:{type:'log',min:1e-13,max:1e-5,unit:'g'}}
   :{x:{type:'linear',min:0,max:100,unit:'Hz'},y:{type:'linear',min:-50,max:50,unit:'μm/s'}};
  writeFileSync(base+'.json',JSON.stringify({svg:{width:300,height:200,viewBox:[10,20,300,200]},
   plot:{x1:40,x2:280,y1:40,y2:200},axes}));
  for(const axis of ['X','Y']){
   const path=axis==='X'?'M30 100 L150 100 L270 100':'M30 40 L150 100 L270 160';
   const extra=axis==='Y'?'<path class="grid" d="M30 75 L150 75 L270 75" stroke="gray"/>':'';
   writeFileSync(join(root,'Z_MACHINE','Z_MACHINE_'+DATE+'_+'+axis+'_'+suffix+'.svg'),
    svg(extra+'<path class="curve" d="'+path+'" stroke="#123456" fill="none"/>'));
  }
 }
 const {server}=await createApplication(root);
 try{
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const browser=await launchCharts();
  try{
   const page=await browser.newPage({viewport:{width:1400,height:900}}),errors:string[]=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+addr.port+'/viewer/index.html');
   await page.waitForFunction(()=>document.title==='drawing');
   await checkToolbar(page,instructions);
   const references:string[]=[];
   page.on('request',req=>{if(req.url().includes('/viewer/reference/'))references.push(req.url());});
   assert.equal(await page.locator('.calibration-overlay').count(),0);
   const chartPoint=async(type:string,x:number,y:number)=>{
    const r=await page.locator('#'+type+'-reference').boundingBox();assert.ok(r);
    return {x:r.x+r.width*x/300,y:r.y+r.height*y/200};
   };
   const click=async(type:string,x:number,y:number)=>{
    const p=await chartPoint(type,x,y);
    await page.mouse.click(p.x,p.y);
    return p;
   };
   const markers=page.locator('g.calibration-marker'),lines=page.locator('.reference-log-line');
   // Select two real SVG pairs via the CAD context menu.
   const ellipse=await page.evaluate(async()=>{
    const url='/viewer/cad_viewer.js',layer=(await import(url)).layers[0];
    const mesh=layer.hoverable.find((m:any)=>m.userData.cadObject.shape_kind==='ellipse');
    layer.scene.updateMatrixWorld(true);layer.camera.updateMatrixWorld(true);
    const v=mesh.getWorldPosition(layer.camera.position.clone()).project(layer.camera);
    const r=layer.renderer.domElement.getBoundingClientRect();
    return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2};
   });
   await page.mouse.click(ellipse.x,ellipse.y,{button:'right'});
   await page.locator('#fab-stage button[data-timestamp="'+DATE+'"]').click();
   for(const [index,axis] of ['X','Y'].entries()){
    await page.locator('#fab-stage .cad-submenu button[aria-label="'+axis+'"]').click();
    await lines.nth(index).waitFor();
    assert.equal(references.length,4,'same folder must not re-read references');
   }
   await page.keyboard.press('Escape');
   const [keyX,keyY]=await lines.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-legend')!));
   assert.equal(JSON.parse(keyX).axis,'X');assert.equal(JSON.parse(keyY).axis,'Y');
   const owners=()=>markers.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-overlay-key')));
   const menu=page.locator('#legend-context-menu');
   const action=async(i:number,name:string,choice?:string)=>{
    await lines.nth(i).click({button:'right'});
    await menu.getByText(name,{exact:true}).click();
    if(choice)await menu.getByText(choice,{exact:true}).click();
    await menu.waitFor({state:'hidden'});
   };
   await click('psd',200,65);
   assert.equal(await markers.count(),0,'base guidelines have no owner');
   await action(1,'线色 ›','红色');
   await click('psd',80,75);
   assert.equal(await markers.count(),0,'grid is excluded from the curve mask');
   const zoom=async(scale:number)=>{
    await page.evaluate(async scale=>{
     const current=Number(document.documentElement.style.zoom)||1;
     window.dispatchEvent(new WheelEvent('wheel',{buttons:1,deltaY:-Math.log(scale/current)/0.0015}));
     await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    },scale);
    assert.ok(Math.abs(await page.evaluate(()=>Number(document.documentElement.style.zoom))-scale)<1e-4);
   };
   await zoom(1.25);
   const first=await chartPoint('psd',70,100);
   await page.mouse.move(first.x,first.y);
   const hover=page.locator('#psd-overlays .calibration-hover');
   await hover.waitFor({state:'visible'});
   const preview=await hover.textContent();
   await page.mouse.click(first.x,first.y);
   await markers.first().waitFor();
   const dot=markers.first().locator('circle');
   const initial=await dot.evaluate(e=>e.getBoundingClientRect().toJSON());
   assert.ok(Math.abs(initial.x+initial.width/2-first.x)<0.1&&Math.abs(initial.y+initial.height/2-first.y)<0.1);
   assert.equal(await markers.first().textContent(),preview);
   assert.ok(Math.abs(initial.width-7*1.25)<0.1);
   assert.match(await markers.first().textContent()||'',/^[\d.]+e-\d+@[\d.]+Hz$/);
   assert.equal(await markers.first().locator('rect').evaluate(e=>getComputedStyle(e).fill),'rgb(255, 255, 255)');
   await click('psd',150,100); // same color, crossing: last painted layer wins
   await click('octave',70,100);
   await click('octave',220,135);
   assert.deepEqual(await owners(),[keyX,keyY,keyX,keyY]);
   await zoom(1);
   await action(0,'线色 ›','绿色');
   await action(0,'重命名');
   await page.locator('.legend-rename-input').fill('测点 X');
   await page.keyboard.press('Enter');
   const colors=()=>markers.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n.querySelector('circle')!).fill));
   const red='rgb(228, 26, 28)',green='rgb(77, 175, 74)';
   assert.deepEqual(await colors(),[green,red,green,red]);
   for(const type of ['psd','octave']){
    const source=await page.locator('#'+type+'-overlays img').first().evaluate(async e=>(await fetch((e as HTMLImageElement).src)).text());
    assert.match(source,/#4DAF4A/i);
   }
   const save=async(name='对比')=>{
    await page.locator('#scene-save-trigger').click();
    await page.locator('#scene-name-input').fill(name);
    await page.locator('#scene-save-confirm').click();
    await page.locator('#scene-save-backdrop').waitFor({state:'hidden'});
    return JSON.parse(readFileSync(join(root,'drawing.json'),'utf8')).scenes[0];
   };
   const scene=await save(),x=scene.overlays[0];
   assert.deepEqual(Object.keys(x),['key','label','color','line','marker']);
   assert.equal(x.key,keyX);assert.equal(x.label,'测点 X');assert.equal(x.color,'#4DAF4A');
   assert.deepEqual(x.line,{lineWidth:2,lineStyle:'none'});
   assert.deepEqual(x.marker.map((m:any)=>m.type),['psd','octave']);
   assert.ok(Math.abs(x.marker[0].x-Math.sqrt(10))<0.1&&Math.abs(x.marker[0].y-1e-9)<1e-10);
   assert.ok(Math.abs(x.marker[1].x-100/6)<0.5&&Math.abs(x.marker[1].y)<0.5);

   // The reference frame and SVG change sizes independently of the saved data.
   let maxError=0;
   const checkPosition=async()=>{
    const errors=await markers.evaluateAll((nodes,overlays)=>nodes.map(n=>{
     const type=n.getAttribute('data-chart-key');
     const item=overlays.find((o:any)=>o.key===n.getAttribute('data-overlay-key'));
     const m=item.marker.find((m:any)=>m.type===type);
     const tx=type==='psd'?Math.log10(m.x)/3:m.x/100;
     const ty=type==='psd'?(Math.log10(m.y)+13)/8:(m.y+50)/100;
     const r=document.getElementById(type+'-reference')!.getBoundingClientRect();
     const dot=n.querySelector('circle')!.getBoundingClientRect(),box=n.querySelector('rect')!.getBoundingClientRect();
     const cx=dot.left+dot.width/2,cy=dot.top+dot.height/2;
     return {dot:Math.max(Math.abs(cx-r.left-(30+240*tx)*r.width/300),Math.abs(cy-r.top-(180-160*ty)*r.height/200)),
      label:Math.max(Math.abs(box.left+box.width/2-cx),Math.abs(box.bottom-cy))};
    }),scene.overlays);
    assert.equal(errors.length,4);
    maxError=Math.max(maxError,...errors.map(e=>e.dot));
    assert.ok(maxError<0.1,'marker error in CSS px: '+maxError);
    assert.ok(errors.every(e=>e.label<1),'label bottom must meet the dot');
   };
   await checkPosition();
   await zoom(0.8);await checkPosition();
   await page.locator('#reference-splitter').press('ArrowDown');await checkPosition();
   await action(0,'关闭');
   assert.deepEqual(await owners(),[keyY,keyY]);
   assert.equal(await page.locator('.reference-overlay-image').count(),2);
   await page.setViewportSize({width:1180,height:740});
   await page.reload();
   await page.locator('#cad-operation-label').click();
   await page.locator('.scene-tree-item').filter({hasText:'对比'}).click();
   await markers.nth(3).waitFor();
   await checkToolbar(page,'对比');
   assert.equal(await page.locator('#cad-operation-label').getAttribute('aria-expanded'),'false');
   assert.equal(await lines.first().textContent(),'测点 X');
   assert.deepEqual(await colors(),[green,red,green,red]);
   await checkPosition();
   await zoom(1.25);await checkPosition();
   console.log('Maximum SVG marker center error at 80%, 100%, 125% zoom and after reload: '+maxError.toFixed(4)+' CSS px');
   await dot.click();
   assert.deepEqual(await owners(),[keyY,keyX,keyY]);
   const savedAgain=await save();
   assert.equal(savedAgain.id,scene.id);
   assert.deepEqual(savedAgain.overlays[0].marker,x.marker.slice(1));
   assert.deepEqual(savedAgain.overlays[1],scene.overlays[1]);

   await save('第二项');
   // Inspect during the click task itself, before any disk or HTTP read can complete.
   const instant=await page.evaluate(()=>{
    document.getElementById('cad-operation-label')!.click();
    return Array.from(document.querySelectorAll('.scene-tree-item')).filter(el=>el.getClientRects().length)
     .map(el=>[el.textContent,getComputedStyle(el,'::before').content]);
   });
   assert.deepEqual(instant,[['对比','none'],['第二项','none']]);
   const rows=page.locator('.scene-tree-item'),sceneMenu=page.locator('#scene-context-menu');
   const picker=page.locator('#cad-operation-label'),options=page.locator('#scene-options');
   await rows.nth(1).waitFor();
   assert.equal(await picker.getAttribute('aria-expanded'),'true');
   const header=await picker.boundingBox(),list=await options.boundingBox();
   assert.ok(header&&list);
   assert.equal(header.x,list.x);
   assert.equal(header.width,list.width);
   assert.equal(header.y+header.height,list.y);
   const stored=()=>JSON.parse(readFileSync(join(root,'drawing.json'),'utf8')).scenes;
   await rows.first().click({button:'right'});
   assert.deepEqual(await sceneMenu.locator('button').allTextContents(),['置顶','重命名','删除']);
   const menuSize=await sceneMenu.evaluate(el=>{
    const zoom=Number(document.documentElement.style.zoom)||1;
    const horizontal=(style:CSSStyleDeclaration)=>zoom*(parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+
     parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth));
    const widest=Math.max(...Array.from(el.querySelectorAll('button'),button=>{
     const range=document.createRange();
     range.selectNodeContents(button);
     return range.getBoundingClientRect().width+horizontal(getComputedStyle(button));
    }));
    return {actual:el.getBoundingClientRect().width,expected:widest+horizontal(getComputedStyle(el))};
   });
   assert.ok(Math.abs(menuSize.actual-menuSize.expected)<1,JSON.stringify(menuSize));
   await page.keyboard.press('Escape');
   assert.ok(await sceneMenu.isHidden());
   assert.ok(await options.isVisible());
   await rows.first().click({button:'right'});
   await sceneMenu.getByText('重命名').click();
   const input=page.locator('#scene-name-input');
   assert.equal(await input.inputValue(),'对比');
   await input.fill('改名后');
   await input.press('Enter');
   await rows.filter({hasText:'改名后'}).waitFor();
   assert.equal(await page.locator('#cad-operation-label').textContent(),'第二项');
   assert.deepEqual(stored()[0],{...savedAgain,name:'改名后',updated_at:stored()[0].updated_at});
   await rows.last().click({button:'right'});
   await sceneMenu.getByText('置顶').click();
   await page.locator('.scene-tree-item[aria-selected="true"]').first().waitFor();
   await page.waitForFunction(()=>document.querySelector('.scene-tree-item')?.textContent==='第二项');
   assert.deepEqual(stored().map((s:any)=>s.name),['第二项','改名后']);
   await rows.first().click({button:'right'});
   await sceneMenu.getByText('重命名').click();
   await input.fill('当前场景');
   await input.press('Enter');
   await page.locator('#scene-save-backdrop').waitFor({state:'hidden'});
   assert.equal(await page.locator('#cad-operation-label').textContent(),'当前场景');
   await page.reload();
   await page.locator('#cad-operation-label').click();
   await rows.nth(1).waitFor();
   assert.deepEqual(await rows.allTextContents(),['当前场景','改名后']);
   const retained=stored()[0];
   await rows.last().click({button:'right'});
   page.on('dialog',async d=>{errors.push('unexpected dialog: '+d.message());await d.dismiss();});
   await sceneMenu.getByText('删除').click();
   await rows.nth(1).waitFor({state:'detached'});
   assert.deepEqual(stored(),[retained]);
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});

import {readdirSync} from 'node:fs';
import {referenceNames} from '../src/shared/reference.ts';

function prepareCharts(root:string){
 prepare(root);
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200"><path class="curve" fill="none" stroke="red" d="M10 20 L150 100 L290 150"/></svg>';
 const axis={type:'linear',min:0,max:100,unit:'Hz'};
 const json=JSON.stringify({svg:{width:300,height:200,viewBox:[0,0,300,200]},plot:{x1:10,x2:290,y1:10,y2:190},axes:{x:axis,y:axis}});
 for(const folder of ['Z_MACHINE','A_MACHINE']){
  for(const file of referenceNames)writeFileSync(join(root,folder,file),file.endsWith('.svg')?svg:json);
  for(const file of readdirSync(join(root,folder)))if(file.includes(DATE))writeFileSync(join(root,folder,file),svg);
 }
}

test('references are lazy, checked once per active folder, and released with the last pair',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-refs-'));
 prepareCharts(root);
 const {server}=await createApplication(root);
 const browser=await launchCharts();
 try{
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const page=await browser.newPage({viewport:{width:1400,height:900}});
  const reads:string[]=[],messages:string[]=[];
  page.on('dialog',async d=>{messages.push(d.message());await d.accept();});
  page.on('request',r=>{if(r.url().includes('/viewer/reference/'))reads.push(r.url());});
  await page.goto('http://127.0.0.1:'+addr.port+'/viewer/index.html');
  await page.waitForFunction(async()=>{const url='/viewer/cad_viewer.js';return (await import(url)).layers.every((l:any)=>l.hoverable.length>0);});
  const lines=page.locator('.reference-log-line');
  const select=async(i:number,axis='X')=>{
   await page.keyboard.press('Escape');
   const point=await page.evaluate(async i=>{
    const url='/viewer/cad_viewer.js',l=(await import(url)).layers[i];
    const mesh=l.hoverable.find((m:any)=>m.userData.cadObject.shape_kind==='ellipse');
    l.scene.updateMatrixWorld(true);l.camera.updateMatrixWorld(true);
    const v=mesh.getWorldPosition(l.camera.position.clone()).project(l.camera),r=l.renderer.domElement.getBoundingClientRect();
    return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2};
   },i);
   await page.mouse.click(point.x,point.y,{button:'right'});
   const stage=page.locator(i?'#subfab-stage':'#fab-stage');
   await stage.locator('button[data-timestamp="'+DATE+'"]').click();
   await stage.locator('.cad-submenu button[aria-label="'+axis+'"]').click();
  };
  const count=async(n:number)=>page.waitForFunction(n=>document.querySelectorAll('.reference-log-line').length===n,n);
  assert.equal(reads.length,0);
  await select(0);await count(1);
  const first=await page.locator('#psd-reference').getAttribute('src');
  assert.match(first!,/^blob:/);
  const path=join(root,'Z_MACHINE',referenceNames[0]),original=readFileSync(path);
  writeFileSync(path,'invalid while in use');
  await select(0,'Y');await count(2);
  assert.equal(reads.length,4);
  writeFileSync(path,original);
  for(const file of referenceNames){
   const p=join(root,'A_MACHINE',file),raw=readFileSync(p);
   writeFileSync(p,Buffer.concat([raw,Buffer.from(' ')]));
   const [dialog]=await Promise.all([page.waitForEvent('dialog',{timeout:30000}),select(1)]);
   assert.ok(dialog.message().includes(file));
   assert.equal(await lines.count(),2);
   assert.equal(await page.locator('#psd-reference').getAttribute('src'),first);
   writeFileSync(p,raw);
  }
  assert.equal(messages.length,4);
  await select(1);await count(3);
  assert.equal(await page.locator('#psd-reference').getAttribute('src'),first);
  await page.keyboard.press('Escape');
  await page.locator('#scene-save-trigger').click();
  await page.locator('#scene-name-input').fill('多目录');
  await page.locator('#scene-save-confirm').click();
  await page.locator('#scene-save-backdrop').waitFor({state:'hidden'});
  const saved=JSON.parse(readFileSync(join(root,'drawing.json'),'utf8')).scenes[0];
  assert.deepEqual(Object.keys(saved).sort(),['created_at','id','name','overlays','updated_at','view']);
  await select(1);await count(2);
  writeFileSync(join(root,'A_MACHINE',referenceNames[0]),'changed');
  await page.locator('#cad-operation-label').click();
  const start=reads.length;
  await page.locator('.scene-tree-item').click();
  await page.locator('#scene-tree-status').filter({hasText:'不一致'}).waitFor();
  assert.equal(reads.length-start,8);
  assert.equal(await lines.count(),2);
  assert.equal(await page.locator('#psd-reference').getAttribute('src'),first);
  await page.locator('#cad-operation-label').click();
  await select(0,'Y');await count(1);
  await select(0);await count(0);
  assert.equal(await page.locator('svg.calibration-overlay,.reference-frame img[src]').count(),0);
  assert.equal(await page.evaluate(async url=>fetch(url).then(()=>true,()=>false),first!),false);
  await page.keyboard.press('Escape');
  writeFileSync(join(root,'A_MACHINE',referenceNames[0]),Buffer.concat([original,Buffer.from(' ')]));
  await select(1);await count(1);
  assert.notEqual(await page.locator('#psd-reference').getAttribute('src'),first);
 }finally{await browser.close();server.close();rmSync(root,{recursive:true,force:true});}
});

test('standalone file HTML reads a selected deck, writes notes and scenes without HTTP',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-local-'));
 prepareCharts(root);
 const browser=await launchCharts();
 try{
  const page=await browser.newPage();
  const issues:string[]=[];
  page.on('request',r=>{if(/^https?:/.test(r.url()))issues.push(r.url());});
  page.on('pageerror',e=>issues.push(e.message));
  // Simulate the picker and permission UI. All file reads and commits target real temp files.
  await page.exposeFunction('projectFiles',(folder:string)=>readdirSync(join(root,folder),{withFileTypes:true}).map(e=>({name:e.name,kind:e.isFile()?'file':'directory'})));
  await page.exposeFunction('projectRead',(folder:string,name:string)=>{
   try{return Array.from(readFileSync(join(root,folder,name)));}catch{return null;}
  });
  await page.exposeFunction('projectWrite',(name:string,body:string)=>{
   assert.ok(['drawing.json','drawing.csv'].includes(name));writeFileSync(join(root,name),body);
  });
  await page.addInitScript(()=>{
   const w=window as any;
   const directory=(folder:string):any=>({
    name:folder,kind:'directory',queryPermission:async()=> 'granted',
    async *values(){yield* await w.projectFiles(folder);},
    getDirectoryHandle:async(name:string)=>directory(name),
    getFileHandle:async(name:string,options:any)=>{
     if(await w.projectRead(folder,name)===null){
      if(!options?.create)throw new DOMException('missing','NotFoundError');
      await w.projectWrite(name,'');
     }
     return {
      getFile:async()=>new File([new Uint8Array(await w.projectRead(folder,name))],name,{lastModified:123}),
      createWritable:async()=>{let body='';return {write:async(s:string)=>{body=s;},close:()=>w.projectWrite(name,body),abort:async()=>{}};}
     };
    }
   });
   w.showDirectoryPicker=async(options:any)=>{
    if(options.mode!=='readwrite')throw Error('readwrite required');
    w.picks=(w.picks||0)+1;
    return directory('');
   };
  });
  await page.goto(new URL('../dist/FACInotFancy.html',import.meta.url).href);
  await checkToolbar(page,instructions,'打开工程');
  await page.locator('#open-project').click();
  await page.waitForFunction(()=>document.title==='drawing');
  assert.match(readFileSync(join(root,'drawing.csv'),'utf8'),/Z_MACHINE/);
  await page.locator('#cad-operation-label').click();
  await page.locator('.scene-tree-empty').waitFor();
  await page.locator('#scene-save-trigger').click();
  assert.ok(await page.locator('#scene-options').isHidden());
  await page.locator('#scene-name-input').fill('离线');
  await page.locator('#scene-save-confirm').click();
  await page.waitForFunction(()=>document.getElementById('scene-save-backdrop')!.hidden ||
   !!document.getElementById('scene-save-error')!.textContent);
  assert.equal(await page.locator('#scene-save-error').textContent(),'');
  assert.equal(await page.locator('#scene-save-backdrop').isHidden(),true);
  const read=()=>JSON.parse(readFileSync(join(root,'drawing.json'),'utf8'));
  assert.equal(read().scenes[0].name,'离线');
  await page.locator('#cad-operation-label').click();
  await page.locator('.scene-tree-item').click({button:'right'});
  await page.locator('#scene-rename').click();
  await page.locator('#scene-name-input').fill('离线改名');
  await page.locator('#scene-save-confirm').click();
  await page.locator('#scene-save-backdrop').waitFor({state:'hidden'});
  assert.equal(read().scenes[0].name,'离线改名');
  await checkToolbar(page,'离线改名','切换工程');
  const doc=read();
  doc.scenes[0].overlays=['X','Y'].map(axis=>({
   key:JSON.stringify({folder:'Z_MACHINE',match:'Z_MACHINE',timestamp:DATE,axis}),
   label:axis,color:'#E41A1C',line:{lineWidth:2,lineStyle:'none'},marker:[{type:'psd',x:15,y:50}]
  }));
  writeFileSync(join(root,'drawing.json'),JSON.stringify(doc));
  await page.locator('#cad-operation-label').click();
  assert.ok(await page.locator('#scene-options').isHidden());
  await page.locator('#cad-operation-label').click();
  await page.locator('.scene-tree-item').click();
  await page.locator('.reference-log-line').nth(1).waitFor();
  assert.equal(await page.locator('.calibration-marker').count(),2);
  await page.setViewportSize({width:360,height:760});
  await checkToolbar(page,'离线改名','切换工程');
  const toggle=page.locator('#cad-operation-label');
  await toggle.click();
  await page.locator('.scene-tree-item').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await toggle.click();
  await page.locator('.scene-tree-item').waitFor();
  await page.locator('#reset-view').click();
  assert.ok(await page.locator('#scene-options').isHidden());
  await page.setViewportSize({width:1400,height:850});
  const width=()=>toggle.evaluate(el=>el.getBoundingClientRect().width);
  const initial=await width();
  const longName='测试机台的多个测点及三个轴向的振动频谱对比场景名称';
  await toggle.click();
  const row=page.locator('.scene-tree-item');
  await row.click({button:'right'});
  await page.locator('#scene-rename').click();
  await page.locator('#scene-name-input').fill(longName);
  await page.locator('#scene-save-confirm').click();
  await row.filter({hasText:longName}).waitFor();
  assert.ok(await width()>initial);
  assert.ok(await toggle.evaluate(el=>el.scrollWidth<=el.clientWidth));
  page.on('dialog',async d=>{issues.push('unexpected dialog: '+d.message());await d.dismiss();});
  await row.click({button:'right'});
  await page.locator('#scene-delete').click();
  await page.locator('.scene-tree-empty').waitFor();
  assert.deepEqual(read(),{scenes:[]});
  assert.equal(await toggle.textContent(),instructions);
  assert.equal(await width(),initial);
  assert.equal(await page.locator('.reference-log-line').count(),2);
  assert.equal(await page.evaluate(()=>(window as any).picks),1);
  assert.deepEqual(issues,[]);
 }finally{await browser.close();rmSync(root,{recursive:true,force:true});}
});

test('Chromium directory handles write both sidecars and reopen via IndexedDB',async()=>{
 // Chromium restricts OPFS on file URLs. Supply a secure test origin in memory
 // to use real FileSystemDirectoryHandle streams without a system picker.
 const browser=await launchCharts();
 try{
  const page=await browser.newPage();
  const html=readFileSync(new URL('../dist/FACInotFancy.html',import.meta.url));
  await page.route('https://project.test/**',route=>route.fulfill({contentType:'text/html',body:html}));
  await page.addInitScript(bytes=>{
   (window as any).showDirectoryPicker=async()=>{
    const root=await navigator.storage.getDirectory();
    const handle=await root.getFileHandle('real.pptx',{create:true});
    const writable=await handle.createWritable();
    await writable.write(new Uint8Array(bytes));await writable.close();
    const dir=await root.getDirectoryHandle('Z_MACHINE',{create:true});
    for(const tag of ['PSD','1-3-Octave'])await dir.getFileHandle('Z_MACHINE_20261204000000_+X_'+tag+'.svg',{create:true});
    return root;
   };
  },Array.from(gifPresentation(true)));
  await page.goto('https://project.test/');
  await page.locator('#open-project').click();
  await page.waitForFunction(()=>document.title==='real');
  await page.locator('#scene-save-trigger').click();
  await page.locator('#scene-name-input').fill('浏览器文件流');
  await page.locator('#scene-save-confirm').click();
  await page.locator('#scene-save-backdrop').waitFor({state:'hidden'});
  const files=await page.evaluate(async()=>{
   const root=await navigator.storage.getDirectory();
   return Promise.all(['real.csv','real.json'].map(async name=>(await (await root.getFileHandle(name)).getFile()).text()));
  });
  assert.match(files[0],/Z_MACHINE,20261204000000/);
  assert.equal(JSON.parse(files[1]).scenes[0].name,'浏览器文件流');
  await page.reload();
  await page.waitForFunction(()=>document.title==='real');
  await page.locator('#cad-operation-label').click();
  await page.locator('.scene-tree-item').filter({hasText:'浏览器文件流'}).waitFor();
 }finally{await browser.close();}
});
