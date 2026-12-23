import {sha256,utf8} from '../shared/binary.ts';
import {catalog,keyFor,parseMeasurementKey} from './cad_svg_catalog.ts';
import type {CadState} from './cad_service.ts';
import type {Axis,Pair,SceneMarker,SceneOverlay} from '../shared/types.ts';
type View={space:string;target:number[];offset:number[];quaternion:number[];up:number[];zoom:number};
type Scene={name:string;view:View;overlays:SceneOverlay[];id:string;created_at:string;updated_at:string};
const hash=(s:string)=>sha256(utf8(s));
const MAX_BYTES=4*1024*1024;
export class Conflict extends Error{constructor(message:string){super(message);this.name='Conflict';}}
function obj(v:unknown,count:number):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==count)throw Error('场景字段不符合当前格式');
 return v as Record<string,unknown>;
}
function label(v:unknown,max:number){if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\x00-\x1f]/.test(v))throw Error('invalid text');return v.trim();}
function vec(v:unknown,len:number){if(!Array.isArray(v)||v.length!==len||v.some(x=>typeof x!=='number'||!Number.isFinite(x)||Math.abs(x)>1e6))throw Error('invalid vector');return v as number[];}
function parseMarker(raw:unknown):SceneMarker {
 const m=obj(raw,3);
 if((m.type!=='psd'&&m.type!=='octave')||
    typeof m.x!=='number'||!Number.isFinite(m.x)||typeof m.y!=='number'||!Number.isFinite(m.y))
  throw Error('invalid marker');
 return {type:m.type,x:m.x,y:m.y};
}
function parseOverlay(raw:unknown):SceneOverlay {
 const o=obj(raw,5),line=obj(o.line,2);
 if(!Array.isArray(o.marker))throw Error('invalid overlay');
 if(o.color!==null&&(typeof o.color!=='string'||!['#E41A1C','#FF7F00','#D6A800','#4DAF4A','#4F99CF','#984EA3','#7E8B96'].includes(o.color)))
  throw Error('invalid color');
 const {lineWidth,lineStyle}=line;
 if((lineWidth!==null&&(typeof lineWidth!=='number'||![2,2.5,3,3.5,4].includes(lineWidth)))||
    (lineStyle!==null&&(typeof lineStyle!=='string'||!['none','8 5','10 4 1 4','10 4 1 4 1 4'].includes(lineStyle))))
  throw Error('invalid line');
 return {key:JSON.stringify(parseMeasurementKey(o.key)),label:label(o.label,4096),color:o.color,line:{lineWidth,lineStyle},marker:o.marker.map(parseMarker)};
}
function parseScene(s:Record<string,unknown>) {
 const name=label(s.name,120),vw=obj(s.view,6);
 if(vw.space!=='picture-bounds-normalized-v1'||typeof vw.zoom!=='number'||!Number.isFinite(vw.zoom)||vw.zoom<=0||vw.zoom>1e6)
  throw Error('invalid view');
 const view:View={space:vw.space,target:vec(vw.target,3),offset:vec(vw.offset,3),quaternion:vec(vw.quaternion,4),up:vec(vw.up,3),zoom:vw.zoom};
 if(Math.hypot(...view.quaternion)<1e-9||Math.hypot(...view.up)<1e-9||Math.hypot(...view.offset)<1e-9)throw Error('invalid camera');
 if(!Array.isArray(s.overlays)||s.overlays.length>500)throw Error('invalid overlays');
 const seen=new Set<string>();
 const overlays=s.overlays.map(raw=>{
  const item=parseOverlay(raw);
  if(seen.has(item.key))throw Error('duplicate key');
  seen.add(item.key);
  return item;
 });
 return {name,view,overlays};
}

function readScenes(raw:string):Scene[] {
 if(utf8(raw).length>MAX_BYTES)throw Error('sidecar too large');
 const doc=obj(JSON.parse(raw.replace(/^\uFEFF/,'')),1);
 if(!Array.isArray(doc.scenes)||doc.scenes.length>500)throw Error('invalid document');
 return doc.scenes.map(value=>{
  const s=obj(value,6),{id,created_at,updated_at}=s;
  if(typeof id!=='string'||!id.trim()||typeof created_at!=='string'||!created_at.trim()||
     typeof updated_at!=='string'||!updated_at.trim())throw Error('invalid metadata');
  return {...parseScene(s),id,created_at,updated_at};
 });
}

// URLs come from the current catalog. Keep them outside the persisted scene objects.
function resolvePairs(state:CadState,scenes:Scene[]){
 const pairs:Record<string,Pair>={};
 if(!scenes.some(s=>s.overlays.length))return pairs;
 const keys=new Set<string>();
 for(const s of scenes)for(const o of s.overlays)keys.add(o.key);
 for(let i=0;i<state.sheets.length;i++)for(let j=0;j<state.sheets[i].objects.length;j++){
  if(state.sheets[i].objects[j].shape_kind!=='ellipse')continue;
  const c=catalog(state.root,state.sheets,i,j,state.fs);
  for(const d of c.dates)for(const axis of ['X','Y','Z'] as Axis[]){
   const pair=c.pairs[d][axis];
   if(!pair)continue;
   const key=keyFor(c,d,axis);
   if(keys.has(key)&&!pairs[key])pairs[key]=pair;
  }
 }
 return pairs;
}

function sceneDocument(state:CadState){
 if(!state.workbook)throw new Conflict('当前没有已载入的 PPTX');
 const path=state.workbook.replace(/\.pptx$/i,'.json'),kind=state.fs.stat(path);
 if(kind!=='missing'&&kind!=='file')throw Error('invalid sidecar');
 const raw=kind==='file'?state.fs.readText(path):null;
 const scenes=raw===null?[]:readScenes(raw);
 return {path,raw,scenes,revision:hash(raw??'{"scenes":[]}')};
}

// Listing scenes must not walk the drawing or enumerate measurement directories.
export function sceneList(state:CadState){
 const {revision,scenes}=sceneDocument(state);
 return {revision,scenes:scenes.map(({id,name})=>({id,name}))};
}

export function sceneResponse(state:CadState,payload?:unknown){
 const doc=sceneDocument(state);
 const {path,raw,scenes}=doc;
 let revision=doc.revision;
 let change:Scene|undefined;
 if(payload!==undefined){
  const p=obj(payload,2);
  if(p.revision!==revision)throw new Conflict('场景已更新，请重新载入');
  if('edit' in p){
   const edit=obj(p.edit,(p.edit as {action?:unknown})?.action==='rename'?3:2);
   const index=scenes.findIndex(s=>s.id===edit.id);
   if(index<0)throw Error('找不到该场景');
   const target=scenes[index];
   if(edit.action==='pin'){
    if(index>0){scenes.splice(index,1);scenes.unshift(target);}
   }else if(edit.action==='delete'){
    if(scenes.some((s,i)=>i!==index&&s.id===edit.id))throw Error('场景 ID 重复，无法删除');
    scenes.splice(index,1);
   }else if(edit.action==='rename'){
    const name=label(edit.name,120);
    if(scenes.some(s=>s!==target&&s.name.toLowerCase()===name.toLowerCase()))
     throw Error('场景名称已存在');
    target.name=name;
    target.updated_at=new Date().toISOString();
   }else throw Error('未知场景操作');
  }else{
   const scene=parseScene(obj(p.scene,3));
   const index=scenes.findIndex(s=>s.name.toLowerCase()===scene.name.toLowerCase());
   const old=scenes[index],now=new Date().toISOString();
   change={...scene,id:old?.id??state.fs.newId(),name:old?.name??scene.name,
    created_at:old?.created_at??now,updated_at:now};
   if(index>=0)scenes[index]=change;
   else if(scenes.length<500)scenes.push(change);
   else throw Error('too many scenes');
  }
 }
 const pairs=payload!==undefined&&!change?{}:resolvePairs(state,scenes);
 if(payload!==undefined){
  if(change&&change.overlays.some(o=>!pairs[o.key]))throw Error('scene key has no current SVG pair');
  const content=JSON.stringify({scenes},null,2)+'\n';
  if(utf8(content).length>MAX_BYTES)throw Error('sidecar too large');
  state.fs.replaceText(path,content,raw);
  revision=hash(content);
 }
 return {filename:path.split(/[\\/]/).pop(),revision,scenes,pairs};
}
