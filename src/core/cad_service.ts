import {selectWorkbookPath} from './workspace.ts';
import {unzipPackage} from '../shared/zip.ts';
import {parsePackage} from './xlsx_spatial.ts';
import {profileCrc32Candidates,sha256,type Bytes,type ByteView} from '../shared/binary.ts';
import type {FilePort} from '../ports/file-port.ts';
import type {XmlPort} from '../ports/xml-port.ts';
import type {EmbeddedBrowserResources} from '../ports/http-port.ts';
import type {Sheet} from '../shared/types.ts';
import type {StartupDiagnostics} from '../shared/performance.ts';
export const imageTypes:Record<string,string>={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.bmp':'image/bmp'};
export function basename(path:string){return path.split(/[\\/]/).pop()||'';}
export function extname(path:string){const n=basename(path),i=n.lastIndexOf('.');return i>=0?n.slice(i):'';}
export function manifest(workbook:string|null,sheets:Sheet[],root:string,revision:number,generation:number,fs:FilePort,embedded?:EmbeddedBrowserResources){
 return {workbook:workbook?basename(workbook):null,generation,content_revision:revision,
 reference_svgs:Object.fromEntries([['psd','PSD_base.svg'],['octave','1-3-Octave_base.svg']].map(([k,f])=>[k,{available:embedded?(k==='psd'?(embedded.psdAvailable??(embedded.psd!==null&&embedded.psd!==undefined)):(embedded.octaveAvailable??(embedded.octave!==null&&embedded.octave!==undefined))):fs.stat(fs.join(root,f))==='file',url:'/viewer/assets/'+f}])),
 layers:['Fab','Subfab'].map((title,i)=>{const s=sheets[i],img=s?.objects.find(o=>o.type==='image');const ox=img?.bounds_emu.x??0,oy=img?.bounds_emu.y??0;
 return {title,sheet:s?.sheet??null,available:!!s,image_origin_emu:img?{x:ox,y:oy}:null,objects:s?.objects.map((o,j)=>{
  const clone=JSON.parse(JSON.stringify(o)) as typeof o;const image_part=clone.image_part;delete clone.image_part;
  clone.bounds_emu.x-=ox;clone.bounds_emu.y-=oy;clone.vertices_px=clone.vertices_px.map(p=>({x:p.x-ox/9525,y:p.y-oy/9525}));
  if(image_part){clone.image_url='/viewer/cad-image/'+i+'/'+j+'?rev='+revision;clone.image_content_type=imageTypes[extname(image_part).toLowerCase()];}return clone;
 })??[]};})};
}
export class CadState{
 workbook:string|null=null;sheets:Sheet[]=[];pkg=new Map<string,ByteView>();revision=0;generation=0;warning:string|null=null;signature='';
 readonly root:string;readonly fs:FilePort;readonly xml:XmlPort;
 readonly embedded?:EmbeddedBrowserResources;readonly diagnostics?:StartupDiagnostics;
 constructor(root:string,fs:FilePort,xml:XmlPort,embedded?:EmbeddedBrowserResources,diagnostics?:StartupDiagnostics){this.root=root;this.fs=fs;this.xml=xml;this.embedded=embedded;this.diagnostics=diagnostics;}
 refresh(initial=false){
  try{
   const select=()=>selectWorkbookPath(this.fs,this.root);
   const p=this.diagnostics?this.diagnostics.measure('workspace.select',select):select(),sig=p?JSON.stringify([p,this.fs.signature(p)]):'empty';
   if(sig===this.signature){this.warning=null;return;}
   if(!p&&this.workbook)throw Error('Workbook temporarily missing');
   const read=()=>this.fs.readBytes(p as string,256*1024*1024);
   const raw=p?(this.diagnostics?this.diagnostics.measure('xlsx.read',read):read()):null;
   const unpack=()=>unzipPackage(raw as Bytes,this.diagnostics),pkg=p?(this.diagnostics?this.diagnostics.measure('zip.unpack',unpack):unpack()):new Map<string,ByteView>();
   if(p&&this.diagnostics&&this.diagnostics.isEnabled())this.diagnostics.measureDiagnostic(()=>{const inputs:ByteView[]=[];pkg.forEach(value=>inputs.push(value));profileCrc32Candidates(inputs,(name,elapsed)=>this.diagnostics!.record(name,elapsed),(name,value,unit)=>this.diagnostics!.recordValue(name,value,unit));});
   const parse=()=>parsePackage(pkg,this.xml,this.diagnostics),sheets=p?(this.diagnostics?this.diagnostics.measure('xlsx.parse',parse):parse()):[];
   if(p&&JSON.stringify([p,this.fs.signature(p)])!==sig)throw Error('Workbook changed during read');
   const geom=(v:Sheet[])=>JSON.stringify(v);
   const images=(v:Map<string,ByteView>)=>{const list:string[]=[];v.forEach((b,k)=>{if(k.indexOf('xl/media/')===0)list.push(k+':'+sha256(b));});return list.sort().join('\n');};
   if(p!==this.workbook||geom(sheets)!==geom(this.sheets)||images(pkg)!==images(this.pkg))this.generation++;
   this.workbook=p;this.sheets=sheets;this.pkg=pkg;this.signature=sig;this.revision++;this.warning=null;
  }catch(e){if(initial)throw e;this.warning=String(e);}
 }
 getManifest(){return {...manifest(this.workbook,this.sheets,this.root,this.revision,this.generation,this.fs,this.embedded),reload_warning:this.warning};}
 image(i:number,j:number){const o=this.sheets[i]?.objects[j],part=o?.image_part;if(!part||part.indexOf('xl/media/')!==0)throw Error('Unknown image');const data=this.pkg.get(part),type=imageTypes[extname(part).toLowerCase()];if(!data||!type)throw Error('Unknown image');return {bytes:data,type};}
}
