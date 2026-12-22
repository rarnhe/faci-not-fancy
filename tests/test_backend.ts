import {payloadBytes} from '../src/shared/http-wire.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parsePackage} from '../src/core/xlsx_spatial.ts';
import {selectCsv,csvRank,nameMatches} from '../src/core/cad_svg_catalog.ts';
import {CadState,manifest} from '../src/core/cad_service.ts';
import {sceneResponse,Conflict} from '../src/core/scene_store.ts';
import {prepare,DATE} from './notes_fixture.ts';
import {createApplication} from '../src/hosts/node.ts';
import {createNodeFilePort} from '../src/adapters/node-fs.ts';
import {createNodeXmlPort} from '../src/adapters/node-xml.ts';
import {selectWorkbookPath} from '../src/core/workspace.ts';
const fs=createNodeFilePort(),xml=createNodeXmlPort();
const selectWorkbook=(d:string)=>selectWorkbookPath(fs,d);
function fixture(){const map=new Map<string,Buffer>();const add=(k:string,s:string)=>map.set(k,Buffer.from(s));const rel=(id:string,type:string,target:string)=>'<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="'+target+'"/>';const rels=(s:string)=>'<Relationships>'+s+'</Relationships>';add('xl/workbook.xml','<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Fab" r:id="a"/><sheet name="Subfab" r:id="b"/></sheets></workbook>');add('xl/_rels/workbook.xml.rels',rels(rel('a','worksheet','worksheets/sheet1.xml')+rel('b','worksheet','worksheets/sheet2.xml')));
 for(let i=1;i<=2;i++){add('xl/worksheets/sheet'+i+'.xml','<worksheet><sheetFormatPr defaultRowHeight="15"/><sheetData><row r="2" hidden="1"/></sheetData></worksheet>');add('xl/worksheets/_rels/sheet'+i+'.xml.rels',rels(rel('d','drawing','../drawings/drawing'+i+'.xml')));const mark=(tag:string,row:number)=>'<'+tag+'><row>'+row+'</row><rowOff>0</rowOff></'+tag+'>';const pic='<pic><nvPicPr><cNvPr name="background"/></nvPicPr><blipFill><blip r:embed="im"/></blipFill><spPr><xfrm><off x="0" y="bad"/><ext cx="900000" cy="762000"/></xfrm></spPr></pic>';const shape='<sp><nvSpPr><cNvPr name="ellipse"/><cNvSpPr/></nvSpPr><spPr><xfrm><off x="0"/><ext cx="10000" cy="10000"/></xfrm><prstGeom prst="ellipse"/></spPr></sp>';add('xl/drawings/drawing'+i+'.xml','<wsDr xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><twoCellAnchor>'+mark('from',0)+mark('to',3)+pic+'</twoCellAnchor><oneCellAnchor>'+mark('from',1)+shape+'</oneCellAnchor></wsDr>');add('xl/drawings/_rels/drawing'+i+'.xml.rels',rels(rel('im','image','../media/image.png')));}
 map.set('xl/media/image.png',Buffer.from([137,80,78,71]));return map;}
test('XLSX strict two layers, hidden row, independent saved geometry and calibration',()=>{const sheets=parsePackage(fixture(),xml);assert.equal(sheets.length,2);assert.equal(sheets[0].objects[1].bounds_emu.y,381000);assert.equal(sheets[0].objects[1].bounds_emu.width,10000);assert.equal(sheets[0].objects[0].vertical_geometry.calibration_status,'applied');const m=manifest('a.xlsx',sheets,'.',1,1,fs);assert.equal(m.layers[0].objects[0].bounds_emu.y,0);assert.equal('image_part' in m.layers[0].objects[0],false);});
test('CSV cross-day strictly earlier and PSD companion',()=>{const p='B_20261204000000_+X_PSD.csv',t='B_20261203235959_+X_Time.csv';assert.equal(csvRank(t,'20261204000000'),1);assert.deepEqual(selectCsv([p,t,'B_20261203235900_+X_Time.csv','C_20261203235959_+X_Time.csv'],'20261204000000','X'),[p,t]);assert.equal(nameMatches('B12_foo','B1'),false);});
test('workbook count and no-write scene reads, optimistic updates',async()=>{const d=mkdtempSync(join(tmpdir(),'faci-'));try{assert.equal(selectWorkbook(d),null);const s=new CadState(d,fs,xml);s.workbook=join(d,'a.xlsx');const empty=sceneResponse(s);assert.equal(existsSync(join(d,'a.json')),false);const scene={name:'A',view:{space:'picture-bounds-normalized-v1',target:[0,0,0],offset:[0,0,2],quaternion:[0,0,0,1],up:[0,1,0],zoom:1},overlays:[]};const a=sceneResponse(s,{revision:empty.revision,scene});const b=sceneResponse(s,{revision:a.revision,scene:{...scene,name:'a'}});assert.equal(a.scenes[0].id,b.scenes[0].id);assert.throws(()=>sceneResponse(s,{revision:empty.revision,scene}),Conflict);writeFileSync(join(d,'a.xlsx'),'');writeFileSync(join(d,'b.xlsx'),'');assert.throws(()=>selectWorkbook(d));}finally{rmSync(d,{recursive:true,force:true})}});
test('HTTP blank startup, private XLSX and write routes',async()=>{const d=mkdtempSync(join(tmpdir(),'faci-'));const {server}=await createApplication(d);try{await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();assert.ok(addr&&typeof addr!=='string');const root='http://127.0.0.1:'+addr.port;const res=await fetch(root+'/viewer/cad-layout.json');assert.equal(res.status,200);assert.equal((await res.json()).layers.length,2);assert.equal((await fetch(root+'/viewer/assets/private.xlsx')).status,404);assert.equal((await fetch(root+'/viewer/cad-svg-style',{method:'POST'})).status,405);}finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(d,{recursive:true,force:true})}});

import {createCoreApplication} from '../src/core/application.ts';
import {PSD_FIXTURE,OCTAVE_FIXTURE} from './embedded_fixture.ts';

test('embedded static resources are authoritative, with no disk fallback even when absent',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-static-'));
 try{
  for(const name of ['index.html','PSD_base.svg','1-3-Octave_base.svg'])writeFileSync(join(root,name),'disk sentinel');
  const html=Buffer.from('\uFEFF<!DOCTYPE html><title>内嵌页面</title>\r\n');
  const port=createNodeFilePort(),guard={...port,stat(path:string){
   assert.ok(!/[\\/](?:index\.html|PSD_base\.svg|1-3-Octave_base\.svg)$/i.test(path),'embedded manifest must not stat static resources');
   return port.stat(path);
  },readBytes(path:string,max:number){
   assert.ok(!/[\\/](?:index\.html|PSD_base\.svg|1-3-Octave_base\.svg)$/i.test(path),'embedded routes must not read static resources');
   return port.readBytes(path,max);
  }};
  const app=createCoreApplication(root,guard,xml,{script:'',embedded:{html,psd:PSD_FIXTURE,octave:OCTAVE_FIXTURE}});
  const get=(url:string)=>app.handle({method:'GET',url,headers:{host:'127.0.0.1:8888'},body:[]});
  for(const [url,data,mime] of [['/viewer/index.html',html,'text/html; charset=utf-8'],['/viewer/assets/PSD_base.svg',PSD_FIXTURE,'image/svg+xml'],['/viewer/assets/1-3-Octave_base.svg',OCTAVE_FIXTURE,'image/svg+xml']] as const){
   const r=get(url);assert.equal(r.status,200);assert.equal(r.headers['Content-Type'],mime);assert.deepEqual(Buffer.from(payloadBytes(r.body)),data);
  }
  assert.equal(app.state.getManifest().reference_svgs.psd.available,true);
  assert.equal(app.state.getManifest().reference_svgs.octave.available,true);
  const absent=createCoreApplication(root,guard,xml,{script:'',embedded:{html,psd:null,octave:null}});
  assert.equal(absent.state.getManifest().reference_svgs.psd.available,false);
  assert.equal(absent.state.getManifest().reference_svgs.octave.available,false);
  assert.equal(absent.handle({method:'GET',url:'/viewer/assets/PSD_base.svg',headers:{host:'127.0.0.1:8888'},body:[]}).status,404);
  // The normal file-backed Node/JXA mode is unchanged.
  const disk=createCoreApplication(root,port,xml,{script:''});
  assert.equal(disk.state.getManifest().reference_svgs.psd.available,true);
  assert.equal(Buffer.from(payloadBytes(disk.handle({method:'GET',url:'/viewer/index.html',headers:{host:'127.0.0.1:8888'},body:[]}).body)).toString(),'disk sentinel');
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
  assert.equal(readFileSync(file,'utf8'),raw);
  const renamed=edit({action:'rename',id,name:' 新名称 '});
  assert.deepEqual(sceneResponse(state).scenes,[{...c,name:'新名称',updated_at:renamed.scenes[0].updated_at},a,b]);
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
