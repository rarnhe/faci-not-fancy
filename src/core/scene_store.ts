import {sha256,utf8} from '../shared/binary.ts';
import type {FilePort} from '../ports/file-port.ts';
import {catalog,keyFor,validName,timestampSeconds} from './cad_svg_catalog.ts';
import type {CadState} from './cad_service.ts';
import type {Axis,SceneMarker,SceneOverlay} from '../shared/types.ts';
type View={space:string;target:number[];offset:number[];quaternion:number[];up:number[];zoom:number};
type Scene={name:string;view:View;overlays:SceneOverlay[];id:string;created_at:string;updated_at:string};
const hash=(s:string)=>sha256(utf8(s));
const EMPTY='{"scenes":[]}';
export class Conflict extends Error{constructor(message:string){super(message);this.name='Conflict';}}
function obj(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('expected object');return v as Record<string,unknown>;}
function label(v:unknown,max:number){if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\x00-\x1f]/.test(v))throw Error('invalid text');return v.trim();}
function vec(v:unknown,len:number){if(!Array.isArray(v)||v.length!==len||v.some(x=>typeof x!=='number'||!Number.isFinite(x)||Math.abs(x)>1e6))throw Error('invalid vector');return v as number[];}
function parseKey(v:unknown){if(typeof v!=='string')throw Error('invalid key');const k=obj(JSON.parse(v));if(Object.keys(k).length!==4||typeof k.folder!=='string'||!validName(k.folder)||typeof k.match!=='string'||!k.match.trim()||typeof k.timestamp!=='string'||timestampSeconds(k.timestamp)===undefined||typeof k.axis!=='string'||!['X','Y','Z'].includes(k.axis))throw Error('invalid key');return JSON.stringify({folder:k.folder,match:k.match,timestamp:k.timestamp,axis:k.axis});}
function parseMarker(raw:unknown):SceneMarker {
 const m=obj(raw);
 if(Object.keys(m).length!==3||(m.type!=='psd'&&m.type!=='octave')||
    typeof m.x!=='number'||!Number.isFinite(m.x)||typeof m.y!=='number'||!Number.isFinite(m.y))
  throw Error('invalid marker');
 return {type:m.type,x:m.x,y:m.y};
}
function parseOverlay(raw:unknown):SceneOverlay {
 const o=obj(raw),line=obj(o.line);
 if(Object.keys(o).length!==5||!Array.isArray(o.marker))throw Error('invalid overlay');
 if(o.color!==null&&(typeof o.color!=='string'||!['#E41A1C','#FF7F00','#D6A800','#4DAF4A','#4F99CF','#984EA3','#7E8B96'].includes(o.color)))
  throw Error('invalid color');
 const {lineWidth,lineStyle}=line;
 if(Object.keys(line).length!==2||
    (lineWidth!==null&&(typeof lineWidth!=='number'||![2,2.5,3,3.5,4].includes(lineWidth)))||
    (lineStyle!==null&&(typeof lineStyle!=='string'||!['none','8 5','10 4 1 4','10 4 1 4 1 4'].includes(lineStyle))))
  throw Error('invalid line');
 return {key:parseKey(o.key),label:label(o.label,4096),color:o.color,line:{lineWidth,lineStyle},marker:o.marker.map(parseMarker)};
}
function validate(v:unknown) {
 const s=obj(v),name=label(s.name,120),vw=obj(s.view);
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
export function loadScenes(path:string,fs:FilePort){if(fs.stat(path)!=='missing'){if(fs.stat(path)!=='file')throw Error('invalid sidecar');const raw=fs.readText(path);if(utf8(raw).length>4*1024*1024)throw Error('invalid sidecar');try{const doc=obj(JSON.parse(raw.replace(/^\uFEFF/,'')));if(Object.keys(doc).length!==1||!Array.isArray(doc.scenes)||doc.scenes.length>500)throw Error('invalid document');const scenes:Scene[]=doc.scenes.map(v=>{const s=obj(v),base=validate(s);if(typeof s.id!=='string'||!s.id||typeof s.created_at!=='string'||!s.created_at)throw Error('invalid metadata');return {...base,id:s.id,created_at:s.created_at,updated_at:typeof s.updated_at==='string'?s.updated_at:s.created_at};});return {revision:hash(raw),scenes,raw};}catch{return {revision:hash(raw),scenes:[] as Scene[],raw}}}return {revision:hash(EMPTY),scenes:[] as Scene[],raw:null};}
function resolveIndex(state:CadState){const m=new Map<string,{files:{psd:string;octave:string};downloadFiles:unknown[]}>();const rel=(s:string)=>decodeURIComponent(s.slice('/viewer/assets/'.length));for(let i=0;i<state.sheets.length;i++)for(let j=0;j<state.sheets[i].objects.length;j++){if(state.sheets[i].objects[j].shape_kind!=='ellipse')continue;const c=catalog(state.root,state.sheets,i,j,state.fs);for(const d of c.dates)for(const a of ['X','Y','Z'] as Axis[]){const p=c.pairs[d]?.[a];if(p){const k=keyFor(c,d,a);if(!m.has(k))m.set(k,{files:{psd:rel(p.psd),octave:rel(p.octave)},downloadFiles:c.csv_files[d]?.[a]??[]});}}}return m;}
export function sceneResponse(state:CadState,payload?:unknown){if(!state.workbook)throw new Conflict('当前没有已载入的 XLSX');const path=state.workbook.replace(/\.xlsx$/i,'.json'),store=loadScenes(path,state.fs),index=resolveIndex(state);
 if(payload!==undefined){const p=obj(payload);if(p.revision!==store.revision)throw new Conflict('场景已更新，请重新载入');const scene=validate(p.scene);if(scene.overlays.some(o=>!index.has(o.key)))throw Error('scene key has no current SVG pair');const existing=store.scenes.findIndex(s=>s.name.toLowerCase()===scene.name.toLowerCase()),now=new Date().toISOString(),old=store.scenes[existing];const next:Scene={...scene,id:old?.id??state.fs.newId(),name:old?.name??scene.name,created_at:old?.created_at??now,updated_at:now};if(existing>=0)store.scenes[existing]=next;else{if(store.scenes.length>=500)throw Error('too many scenes');store.scenes.push(next)}
 const raw=JSON.stringify({scenes:store.scenes},null,2)+'\n';if(utf8(raw).length>4*1024*1024)throw Error('sidecar too large');state.fs.replaceText(path,raw,store.raw);store.revision=hash(raw);
 }return {filename:path.split(/[\\/]/).pop(),revision:store.revision,scenes:store.scenes.map(s=>({...s,overlays:s.overlays.map(o=>{const r=index.get(o.key);return {...o,files:r?.files??null,downloadFiles:r?.downloadFiles??[]};})}))};}
