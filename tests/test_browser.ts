import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApplication} from '../main.ts';
test('Chromium WebGL blank CAD with independently fitted reference images',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-browser-'));const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="white"/><path d="M0 180 L140 15 L300 170" stroke="blue" fill="none"/></svg>';
 writeFileSync(join(root,'PSD_base.svg'),svg);writeFileSync(join(root,'1-3-Octave_base.svg'),svg);
 const {server}=await createApplication(root);try{await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');
 const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{const page=await browser.newPage({viewport:{width:1200,height:800}});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+addr.port+'/viewer/index.html');await page.waitForSelector('#fab-stage canvas');await page.waitForSelector('#subfab-stage canvas');await page.waitForFunction(()=>['psd-reference','octave-reference'].every(id=>{const e=document.getElementById(id) as HTMLImageElement;return e?.complete&&e.naturalWidth>0}));assert.equal(await page.locator('.cad-layer canvas').count(),2);await page.locator('#main-splitter').focus();await page.keyboard.press('ArrowRight');await page.locator('#reference-splitter').focus();await page.keyboard.press('ArrowDown');assert.deepEqual(errors,[]);
 }finally{await browser.close();}
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(root,{recursive:true,force:true});}
});
