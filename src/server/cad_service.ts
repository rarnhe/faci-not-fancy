import {readdirSync,statSync,existsSync} from 'node:fs';
import {join,basename,extname} from 'node:path';
import {createHash} from 'node:crypto';
import {readPackage,parsePackage} from './xlsx_spatial.ts';
import type {Sheet} from '../shared/types.ts';
export const imageTypes:Record<string,string>={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.bmp':'image/bmp'};
export function selectWorkbook(root:string){if(!existsSync(root))return null;const names=readdirSync(root,{withFileTypes:true}).filter(e=>e.isFile()&&!e.isSymbolicLink()&&/\.xlsx$/i.test(e.name)&&!e.name.startsWith('~$')&&!e.name.startsWith('.')).map(e=>e.name);if(names.length>1)throw Error('assets contains multiple XLSX files');return names.length?join(root,names[0]):null;}
export function manifest(workbook:string|null,sheets:Sheet[],root:string,revision:number,generation:number){return {workbook:workbook?basename(workbook):null,generation,content_revision:revision,reference_svgs:Object.fromEntries([['psd','PSD_base.svg'],['octave','1-3-Octave_base.svg']].map(([k,f])=>[k,{available:existsSync(join(root,f)),url:'/viewer/assets/'+f}])),layers:['Fab','Subfab'].map((title,i)=>{const s=sheets[i],img=s?.objects.find(o=>o.type==='image');const ox=img?.bounds_emu.x??0,oy=img?.bounds_emu.y??0;return {title,sheet:s?.sheet??null,available:!!s,image_origin_emu:img?{x:ox,y:oy}:null,objects:s?.objects.map((o,j)=>{const {image_part,...v}=structuredClone(o);v.bounds_emu.x-=ox;v.bounds_emu.y-=oy;v.vertices_px=v.vertices_px.map(p=>({x:p.x-ox/9525,y:p.y-oy/9525}));if(image_part){v.image_url='/viewer/cad-image/'+i+'/'+j+'?rev='+revision;v.image_content_type=imageTypes[extname(image_part).toLowerCase()];}return v})??[]};})};}
export class CadState {
 workbook:string|null=null;sheets:Sheet[]=[];pkg=new Map<string,Buffer>();revision=0;generation=0;warning:string|null=null;signature='';private pending:Promise<void>|null=null;
 readonly root:string;
 constructor(root:string){this.root=root;}
 async refresh(initial=false){if(this.pending)return this.pending;this.pending=this.load(initial).finally(()=>{this.pending=null});return this.pending;}
 private async load(initial:boolean){try{const p=selectWorkbook(this.root),st=p?statSync(p):null,sig=p?JSON.stringify([p,st!.size,st!.mtimeMs,st!.ctimeMs]):'empty';if(sig===this.signature){this.warning=null;return}
 const pkg=p?await readPackage(p):new Map<string,Buffer>(),sheets=p?parsePackage(pkg):[];
 if(p){const next=statSync(p);if(next.size!==st!.size||next.mtimeMs!==st!.mtimeMs||next.ctimeMs!==st!.ctimeMs)throw Error('workbook changed during read')}
 const geom=(v:Sheet[])=>JSON.stringify(v.map(s=>[s.sheet,s.objects.map(o=>[o.type,o.shape_kind,o.name,o.text,o.bounds_emu,o.rotation_degrees,o.alt_text,o.colors,o.text_layout,o.outline_width_px])]));
 const imageHash=(v:Map<string,Buffer>)=>JSON.stringify([...v].filter(([k])=>k.startsWith('xl/media/')).map(([k,b])=>[k,createHash('sha256').update(b).digest('hex')]).sort());
 if(p!==this.workbook||geom(sheets)!==geom(this.sheets)||imageHash(pkg)!==imageHash(this.pkg))this.generation++;
 this.workbook=p;this.sheets=sheets;this.pkg=pkg;this.signature=sig;this.revision++;this.warning=null;
 }catch(e){if(initial)throw e;this.warning=String(e);}}
 getManifest(){return {...manifest(this.workbook,this.sheets,this.root,this.revision,this.generation),reload_warning:this.warning};}
 image(i:number,j:number){const o=this.sheets[i]?.objects[j],part=o?.image_part;if(!part||!part.startsWith('xl/media/'))throw Error('Unknown image');const bytes=this.pkg.get(part),type=imageTypes[extname(part).toLowerCase()];if(!bytes||!type)throw Error('Unknown image');return {bytes,type};}
}
