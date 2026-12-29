import {referenceFile} from '../src/shared/reference.ts';
import {presentationParts} from './gif_presentation_fixture.ts';
import {payloadBytes} from '../src/shared/http-wire.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parsePackage} from '../src/core/pptx_spatial.ts';
import {selectCsv,csvRank,nameMatches} from '../src/core/cad_svg_catalog.ts';
import {CadState,manifest} from '../src/core/cad_service.ts';
import {sceneList,sceneResponse,Conflict} from '../src/core/scene_store.ts';
import {prepare,DATE} from './notes_fixture.ts';
import {createApplication} from '../src/hosts/node.ts';
import {createNodeFilePort} from '../src/adapters/node-fs.ts';
import {createNodeXmlPort} from '../src/adapters/node-xml.ts';
import {selectWorkbookPath} from '../src/core/workspace.ts';
const fs=createNodeFilePort(),xml=createNodeXmlPort();
const selectWorkbook=(d:string)=>selectWorkbookPath(fs,d);

function replaceXml(pkg:Map<string,Buffer>,path:string,from:string,to:string){
 const source=pkg.get(path)!.toString();
 assert.ok(source.includes(from));
 pkg.set(path,Buffer.from(source.replace(from,to)));
}
const deck='ppt/presentation.xml',slide='ppt/slides/slide1.xml',layout='ppt/slideLayouts/slideLayout1.xml';
test('PPTX order, layout picture, master fill and absolute EMU transforms',()=>{
 const pkg=presentationParts(true);
 replaceXml(pkg,deck,'r:id="a"/><p:sldId id="257" r:id="b"','r:id="b"/><p:sldId id="257" r:id="a"');
 replaceXml(pkg,slide,'<p:cSld>','<p:cSld name="下层">');
 replaceXml(pkg,slide,'<p:spTree>','<p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph/></p:nvPr></p:nvSpPr></p:sp><p:pic/>');
 replaceXml(pkg,layout,'x="0" y="0"','x="-9525" y="19050"');
 replaceXml(pkg,slide,'<a:xfrm>','<a:xfrm rot="5400000">');
 const slides=parsePackage(pkg,xml);
 assert.deepEqual(slides.map(s=>s.sheet),['Fab','下层']);
 const [a,b]=slides.map(s=>s.objects);
 assert.deepEqual(a[0].bounds_emu,{x:0,y:0,width:7620000,height:3810000});
 assert.equal(a[0].geometry_source,'slide size');
 assert.equal(a[0].image_part,'ppt/media/image2.gif');
 assert.equal(b[0].image_part,'ppt/media/image1.gif');
 assert.equal(b.length,3);
 assert.equal(b[1].rotation_degrees,90);
 assert.deepEqual(b[1].bounds_emu,a[1].bounds_emu);
 assert.deepEqual(b[1].bounds_emu,{x:1000000,y:500000,width:5000000,height:2800000});
 const m=manifest('a.pptx',slides,1,1);
 assert.deepEqual(m.layers[1].image_origin_emu,{x:-9525,y:19050});
 assert.equal(m.layers[1].objects[1].bounds_emu.y,480950);
 assert.equal('image_part' in m.layers[0].objects[0],false);
});
test('PPTX layout overrides master background and resolves its own image relationship',()=>{
 const pkg=presentationParts(true);
 const master='ppt/slideMasters/slideMaster1.xml';
 const source=pkg.get(layout)!.toString();
 const pic=source.slice(source.indexOf('<p:pic>'),source.indexOf('</p:pic>')+8);
 replaceXml(pkg,master,'<p:spTree/>','<p:spTree>'+pic+'</p:spTree>');
 replaceXml(pkg,layout,pic,'');
 replaceXml(pkg,'ppt/slideMasters/_rels/slideMaster1.xml.rels','</Relationships>',
  '<Relationship Id="im" Type="urn:test/image" Target="../media/image2.gif"/></Relationships>');
 assert.equal(parsePackage(pkg,xml)[0].objects[0].image_part,'ppt/media/image2.gif');
 replaceXml(pkg,layout,'<p:sldLayout ','<p:sldLayout showMasterSp="0" ');
 replaceXml(pkg,layout,'<p:cSld>','<p:cSld><p:bg><p:bgPr><a:blipFill><a:blip r:embed="im"/></a:blipFill></p:bgPr></p:bg>');
 const image=parsePackage(pkg,xml)[0].objects[0];
 assert.equal(image.image_part,'ppt/media/image1.gif');
 assert.equal(image.geometry_source,'slide size');
});
test('PPTX adjacent tiles resolve per source and use the whole layer origin',()=>{
 const pkg=presentationParts(true,true);
 replaceXml(pkg,slide,'<p:spTree>','<p:spTree><p:pic/>');
 replaceXml(pkg,layout,'x="0" y="0"','x="-9525" y="9525"');
 const sheets=parsePackage(pkg,xml);
 assert.deepEqual(sheets[0].objects.slice(0,2).map(o=>o.image_part),['ppt/media/image2.gif','ppt/media/image1.gif']);
 const m=manifest('tiles.pptx',sheets,3,1);
 assert.deepEqual(m.layers[0].image_origin_emu,{x:-9525,y:0});
 assert.deepEqual(m.layers[0].objects.map(o=>o.bounds_emu.x),[3819525,0,1009525,2009525]);
 assert.equal(m.layers[1].objects[1].image_url,'/viewer/cad-image/1/1?rev=3');
});
test('PPTX checks inherited counts, rotated overlap, one EMU overlap, full fills and broken second links',()=>{
 const master='ppt/slideMasters/slideMaster1.xml';
 for(const [path,from,to,pattern] of [
  [layout,'<p:sldLayout ','<p:sldLayout showMasterSp="0" ',/slide 1 = 1, slide 2 = 2/],
  [master,'x="3810000"','x="3809999"',/Fab: overlapping background images/],
  [layout,'<a:xfrm>','<a:xfrm rot="2700000">',/overlapping background images/],
  [layout,'r:embed="im"','r:embed="bad"',/image relationship bad/],
  [layout,'<p:cSld>','<p:cSld><p:bg><p:bgPr><a:blipFill><a:blip r:embed="im"/></a:blipFill></p:bgPr></p:bg>',/overlapping background images/]
 ] as const){
  const pkg=presentationParts(false,true);
  replaceXml(pkg,path,from,to);
  assert.throws(()=>parsePackage(pkg,xml),pattern);
 }
});
test('PPTX discovery skips temporary files and accepts uppercase extensions',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-deck-'));
 try{
  for(const name of ['~$temp.pptx','.hidden.pptx','ignored.zip'])writeFileSync(join(root,name),'');
  assert.equal(selectWorkbook(root),null);
  const path=join(root,'工程.PPTX');writeFileSync(path,'');
  assert.equal(selectWorkbook(root),path);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('PPTX rejects invalid pages, hidden or malformed backgrounds, broken links and missing Y',()=>{
 for(const [path,from,to,error] of [
  [deck,'<p:sldId id="257" r:id="b"/>','',/exactly 2 slides/],
  [slide,'<p:sld ','<p:sld showMasterSp="0" ',/found 0/],
  [layout,'<p:spTree>','<p:spTree><p:pic/>',/invalid integer EMU/],
  [slide,'y="500000"','',/invalid integer EMU/],
  ['ppt/slides/_rels/slide1.xml.rels','/slideLayout"','/other"',/slideLayout relationship/],
  ['ppt/slideLayouts/_rels/slideLayout1.xml.rels','Target="../media','TargetMode="External" Target="../media',/image relationship/]
 ] as const){
  const pkg=presentationParts(true);replaceXml(pkg,path,from,to);
  assert.throws(()=>parsePackage(pkg,xml),error);
 }
});
test('CSV cross-day strictly earlier and PSD companion',()=>{const p='B_20261204000000_+X_PSD.csv',t='B_20261203235959_+X_Time.csv';assert.equal(csvRank(t,'20261204000000'),1);assert.deepEqual(selectCsv([p,t,'B_20261203235900_+X_Time.csv','C_20261203235959_+X_Time.csv'],'20261204000000','X'),[p,t]);assert.equal(nameMatches('B12_foo','B1'),false);});
test('workbook count and no-write scene reads, optimistic updates',async()=>{const d=mkdtempSync(join(tmpdir(),'faci-'));try{assert.equal(selectWorkbook(d),null);const s=new CadState(d,fs,xml);s.workbook=join(d,'a.pptx');const empty=sceneResponse(s);assert.equal(existsSync(join(d,'a.json')),false);const scene={name:'A',view:{space:'picture-bounds-normalized-v1',target:[0,0,0],offset:[0,0,2],quaternion:[0,0,0,1],up:[0,1,0],zoom:1},overlays:[]};const a=sceneResponse(s,{revision:empty.revision,scene});const b=sceneResponse(s,{revision:a.revision,scene:{...scene,name:'a'}});assert.equal(a.scenes[0].id,b.scenes[0].id);assert.throws(()=>sceneResponse(s,{revision:empty.revision,scene}),Conflict);writeFileSync(join(d,'a.pptx'),'');writeFileSync(join(d,'b.pptx'),'');assert.throws(()=>selectWorkbook(d));}finally{rmSync(d,{recursive:true,force:true})}});
test('HTTP blank startup, private PPTX and write routes',async()=>{const d=mkdtempSync(join(tmpdir(),'faci-'));const {server}=await createApplication(d);try{await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const root='http://127.0.0.1:'+addr.port;const res=await fetch(root+'/viewer/cad-layout.json');assert.equal(res.status,200);assert.equal((await res.json()).layers.length,2);assert.equal((await fetch(root+'/viewer/assets/private.pptx')).status,404);assert.equal((await fetch(root+'/viewer/cad-svg-style',{method:'POST'})).status,405);}finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(d,{recursive:true,force:true})}});

import {createCoreApplication} from '../src/core/application.ts';
import {PSD_FIXTURE,OCTAVE_FIXTURE} from './embedded_fixture.ts';

test('only named reference files in test directories are exposed on demand',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-static-'));
 try{
  const html=Buffer.from('<!DOCTYPE html><title>内嵌页面</title>'),dir=join(root,'test');
  mkdirSync(dir);writeFileSync(join(root,'PSD_base.svg'),'wrong');
  const app=createCoreApplication(root,fs,xml,{script:'',embedded:{html}});
  const get=(url:string)=>app.handle({method:'GET',url,headers:{host:'127.0.0.1:8888'},body:[]});
  assert.equal('reference_svgs' in app.state.getManifest(),false);
  assert.deepEqual(Buffer.from(payloadBytes(get('/viewer/index.html').body)),html);
  assert.throws(()=>referenceFile([{kind:'file',name:'psd_base.svg'},{kind:'file',name:'PSD_BASE.SVG'}],'psd_base.svg'),/多个/);
  const url='/viewer/reference/test/psd_base.svg';
  assert.equal(get(url).status,404);
  writeFileSync(join(dir,'PSD_BASE.SVG'),PSD_FIXTURE);
  assert.deepEqual(Buffer.from(payloadBytes(get(url).body)),PSD_FIXTURE);
  writeFileSync(join(dir,'PSD_BASE.SVG'),OCTAVE_FIXTURE);
  assert.deepEqual(Buffer.from(payloadBytes(get(url).body)),OCTAVE_FIXTURE);
  writeFileSync(join(dir,'secret.json'),'private');
  for(const path of ['/viewer/assets/PSD_base.svg','/viewer/reference/test/secret.json','/viewer/assets/test/secret.json','/viewer/reference/%2e%2e/psd_base.svg'])
   assert.equal(get(path).status,404);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('scene files and API use the same complete overlays and reject extra or missing fields',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-scene-'));
 try{
  prepare(root);
  const state=new CadState(root,fs,xml);state.refresh(true);
  const file=join(root,'drawing.json');
  const key=JSON.stringify({folder:'Z_MACHINE',match:'Z_MACHINE',timestamp:DATE,axis:'X'});
  const overlay={key,label:'机台',color:null,line:{lineWidth:null,lineStyle:null},marker:[]};
  const legacy={key,label:'旧场景',style:{color:null,lineWidth:null,lineStyle:null}};
  const view={space:'picture-bounds-normalized-v1',target:[0,0,0],offset:[0,0,2],quaternion:[0,0,0,1],up:[0,1,0],zoom:1};
  const scene={name:'新场景',view,overlays:[overlay]};
  const {revision}=sceneResponse(state);
  const save=(...overlays:unknown[])=>sceneResponse(state,{revision,scene:{...scene,overlays}});
  for(const invalid of [legacy,{...overlay,style:legacy.style},{...overlay,label:undefined},
   {...overlay,color:'red'},{...overlay,line:{lineWidth:9,lineStyle:'none'}},{...overlay,marker:null},
   {...overlay,key:JSON.stringify({folder:'Z_MACHINE',timestamp:DATE,axis:'X'})},
   {...overlay,key:JSON.stringify({...JSON.parse(key),sheet:'FAB'})}])
   assert.throws(()=>save(invalid));
  for(const marker of [{type:'other',x:1,y:2},{type:'psd',x:Infinity,y:1},{type:'psd',x:'12',y:2},
   {type:'octave',x:1,y:NaN},{type:'octave',x:1,y:2,color:'#fff'}])
   assert.throws(()=>save({...overlay,marker:[marker]}));
  const reordered=JSON.stringify({axis:'X',timestamp:DATE,folder:'Z_MACHINE',match:'Z_MACHINE'});
  assert.throws(()=>save(overlay,{...overlay,key:reordered}),/duplicate key/);
  assert.throws(()=>sceneResponse(state,{revision,scene:{...scene,version:1}}));
  assert.throws(()=>sceneResponse(state,{revision,scene,extra:true}));
  assert.equal(existsSync(file),false);

  const saved=save(overlay);
  const doc=JSON.parse(readFileSync(file,'utf8')),stored=doc.scenes[0];
  assert.deepEqual(doc,{scenes:saved.scenes});
  assert.deepEqual(stored.overlays,[overlay]);
  const noScan=new CadState(root,{...fs,listEntries(){throw Error('list must not scan measurement folders');}},xml);
  noScan.workbook=state.workbook;noScan.sheets=state.sheets;
  assert.deepEqual(sceneList(noScan),{revision:saved.revision,scenes:[{id:stored.id,name:stored.name}]});
  assert.deepEqual(sceneResponse(state),saved);
  assert.deepEqual(Object.keys(saved.pairs),[key]);
  assert.match(saved.pairs[key].psd,/^\/viewer\/assets\/Z_MACHINE\/.*_PSD\.svg$/);

  for(const invalid of [{...stored,updated_at:undefined},{...stored,updated_at:''},{...stored,extra:1},
   {...stored,view:{...view,extra:1}},{...stored,overlays:[legacy]},{...stored,overlays:[{...overlay,marker:undefined}]}]){
   const raw=JSON.stringify({scenes:[stored,invalid]});
   writeFileSync(file,raw);
   assert.throws(()=>sceneResponse(state));
   assert.throws(()=>sceneResponse(state,{revision:saved.revision,scene}),e=>!(e instanceof Conflict));
   assert.equal(readFileSync(file,'utf8'),raw);
  }
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('scene edits preserve saved data and reject stale or invalid changes without writing',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-edit-'));
 try{
  prepare(root);
  const state=new CadState(root,fs,xml);state.refresh(true);
  const file=join(root,'drawing.json');
  const view={space:'picture-bounds-normalized-v1',target:[0,0,0],offset:[0,0,2],quaternion:[0,0,0,1],up:[0,1,0],zoom:1};
  let result=sceneResponse(state);
  for(const name of ['A','B','C'])
   result=sceneResponse(state,{revision:result.revision,scene:{name,view,overlays:[]}});
  const [a,b,c]=result.scenes,id=c.id;
  const pinned=sceneResponse(state,{revision:result.revision,edit:{action:'pin',id}});
  assert.deepEqual(pinned.scenes,[c,a,b]);
  const raw=readFileSync(file,'utf8');
  assert.throws(()=>sceneResponse(state,{revision:result.revision,edit:{action:'pin',id:a.id}}),Conflict);
  const edit=(value:unknown)=>sceneResponse(state,{revision:pinned.revision,edit:value});
  for(const name of ['a','  ','x'.repeat(121)])assert.throws(()=>edit({action:'rename',id,name}));
  assert.throws(()=>edit({action:'pin',id:'missing'}));
  assert.throws(()=>edit({action:'remove',id}));
  assert.throws(()=>edit({action:'delete',id:'missing'}));
  assert.throws(()=>edit({action:'delete',id,name:'A'}));
  assert.equal(readFileSync(file,'utf8'),raw);
  const renamed=edit({action:'rename',id,name:' 新名称 '});
  assert.deepEqual(sceneResponse(state).scenes,[{...c,name:'新名称',updated_at:renamed.scenes[0].updated_at},a,b]);
  assert.throws(()=>edit({action:'delete',id}),Conflict);
  const remove=(revision:string,id:string)=>sceneResponse(state,{revision,edit:{action:'delete',id}});
  const remaining=remove(renamed.revision,a.id);
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{scenes:[renamed.scenes[0],b]});
  const one=remove(remaining.revision,id);
  remove(one.revision,b.id);
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{scenes:[]});
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('invalid scene documents fail both HTTP reads and writes without replacing the original',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-invalid-scene-'));
 try{
  prepare(root);
  const app=createCoreApplication(root,fs,xml,{script:''}),file=join(root,'drawing.json');
  const view={space:'picture-bounds-normalized-v1',target:[0,0,0],offset:[0,0,2],quaternion:[0,0,0,1],up:[0,1,0],zoom:1};
  const payload={revision:sceneResponse(app.state).revision,scene:{name:'对比',view,overlays:[]}};
  const request=(method:string)=>app.handle({method,url:'/viewer/scenes.json',
   headers:{host:'127.0.0.1:8888','content-type':'application/json'},body:Buffer.from(JSON.stringify(payload))});
  for(const raw of ['','{','[]','{}','{"version":1,"scenes":[]}']){
   writeFileSync(file,raw);
   assert.equal(request('GET').status,400);
   assert.equal(request('POST').status,400);
   assert.equal(readFileSync(file,'utf8'),raw);
  }
 }finally{rmSync(root,{recursive:true,force:true});}
});
