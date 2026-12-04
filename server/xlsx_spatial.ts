import {DOMParser} from '@xmldom/xmldom';
import {open, type ZipFile} from 'yauzl';
import {posix} from 'node:path';
import type {DrawingObject,Sheet} from '../shared/types.ts';
import {rectangleSpecs, rectangleOverlap, ellipseRectangleRelation, worldRectFromEmu} from '../shared/cad_geometry.ts';
const EMU=9525, MAX=64*1024*1024;
type E=Element;
const children=(n:E|null|undefined):E[]=>n?Array.from(n.childNodes).filter((v):v is E=>v.nodeType===1):[];
const child=(n:E|null|undefined,k:string)=>children(n).find(e=>e.localName===k);
const descendants=(n:E|null|undefined):E[]=>n?[n,...children(n).flatMap(descendants)]:[];
const find=(n:E|null|undefined,k:string)=>descendants(n).find(e=>e.localName===k);
const attr=(n:E|null|undefined,k:string)=>n?.getAttribute(k)??'';
const localAttr=(n:E|undefined,k:string)=>n?Array.from(n.attributes).find(a=>a.localName===k)?.value??'':'';
const flag=(s:string)=>s==='1'||s.toLowerCase()==='true';
function integer(s:string){if(!/^-?\d+$/.test(s)||!Number.isSafeInteger(Number(s)))throw Error('invalid integer EMU: '+s);return Number(s);}
function maybeInt(s:string){try{return integer(s)}catch{return undefined}}
function roundRatio(n:bigint,d:bigint){if(d<=0n)throw Error('invalid denominator');const sign=n<0n?-1n:1n;const a=n*sign,q=a/d,r=a%d;return integer(String(sign*(q+(r*2n>d||(r*2n===d&&q%2n===1n)?1n:0n))));}
function pointHeight(s:string){if(!/^\d+(?:\.\d+)?$/.test(s)||Number(s)>409.5)throw Error('invalid row height');const [a,b='']=s.split('.');return roundRatio(BigInt(a+b)*12700n,10n**BigInt(b.length));}
function parseXml(data:Buffer){const s=data.toString('utf8');if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('DTD prohibited');const doc=new DOMParser({errorHandler:{warning:()=>{},error:m=>{throw Error(m)},fatalError:m=>{throw Error(m)}}}).parseFromString(s,'application/xml');return doc.documentElement as unknown as E;}
export async function readPackage(path:string):Promise<Map<string,Buffer>>{
 return new Promise((resolve,reject)=>{open(path,{lazyEntries:true,validateEntrySizes:true},(error,z)=>{
 if(error||!z){reject(error??Error('zip open failed'));return}
 const result=new Map<string,Buffer>();let total=0;let failed=false;
 const fail=(err:unknown)=>{if(!failed){failed=true;z.close();reject(err)}};
 z.on('error',fail);z.on('end',()=>{if(!failed)resolve(result)});
 z.on('entry',entry=>{if(failed)return;const name=entry.fileName;
 if(!/^xl\/(?:.*\.xml|.*\.rels|media\/[^/]+)$/i.test(name)){z.readEntry();return}
 if(entry.uncompressedSize>MAX||total+entry.uncompressedSize>256*1024*1024||result.has(name)){fail(Error('ZIP size or duplicate entry: '+name));return}
 z.openReadStream(entry,(err,stream)=>{if(err||!stream){fail(err??Error('ZIP stream'));return}
 const chunks:Buffer[]=[];let size=0;stream.on('error',fail);stream.on('data',(c:Buffer)=>{size+=c.length;if(size>MAX){stream.destroy(Error('ZIP size limit'));return}chunks.push(c)});
 stream.on('end',()=>{if(failed)return;total+=size;result.set(name,Buffer.concat(chunks));z.readEntry()})})
 });z.readEntry();
 })});
}
function resolvePart(source:string,target:string){if(!target||target.includes('\\')||target.includes(':'))throw Error('invalid relationship target');const p=posix.normalize(target.startsWith('/')?target.slice(1):posix.join(posix.dirname(source),target));if(!p.startsWith('xl/'))throw Error('relationship outside package');return p;}
function relationships(pkg:Map<string,Buffer>,source:string){const p=posix.join(posix.dirname(source),'_rels',posix.basename(source)+'.rels');const data=pkg.get(p);const map=new Map<string,{type:string;target:string}>();if(data)for(const e of children(parseXml(data)))if(attr(e,'TargetMode')!=='External')map.set(attr(e,'Id'),{type:attr(e,'Type'),target:resolvePart(source,attr(e,'Target'))});return map;}
function xml(pkg:Map<string,Buffer>,p:string){const data=pkg.get(p);if(!data)throw Error('Missing package part: '+p);return parseXml(data);}
class Rows{
 defaultHeight:number|undefined;overrides:[number,number][]=[];
 constructor(root:E){try{const fmt=child(root,'sheetFormatPr');const base=pointHeight(attr(fmt,'defaultRowHeight'));const zero=flag(attr(fmt,'zeroHeight'));this.defaultHeight=zero?0:base;
 for(const row of children(child(root,'sheetData')).filter(e=>e.localName==='row')){const i=integer(attr(row,'r'))-1;if(i<0||i>=1048576)throw Error('invalid row');const h=flag(attr(row,'hidden'))?0:zero&&!row.hasAttribute('hidden')&&!row.hasAttribute('ht')?0:row.hasAttribute('ht')?pointHeight(attr(row,'ht')):base;this.overrides.push([i,h-this.defaultHeight]);}
 this.overrides.sort((a,b)=>a[0]-b[0]);}catch{this.defaultHeight=undefined;this.overrides=[]}}
 marker(m:E|undefined){try{const i=integer(child(m,'row')?.textContent??''),off=integer(child(m,'rowOff')?.textContent??'');if(i<0||i>=1048576)throw Error('invalid row');if(i===0)return off;if(this.defaultHeight===undefined)return undefined;return i*this.defaultHeight+off+this.overrides.reduce((s,[j,d])=>s+(j<i?d:0),0)}catch{return undefined}}
}
const aliases:Record<string,string>={tx1:'dk1',bg1:'lt1',tx2:'dk2',bg2:'lt2'};
const defaultPalette:Record<string,string>={dk1:'000000',lt1:'FFFFFF',dk2:'1F497D',lt2:'EEECE1',accent1:'4F81BD',accent2:'C0504D',accent3:'9BBB59',accent4:'8064A2',accent5:'4BACC6',accent6:'F79646',hlink:'0000FF',folHlink:'800080'};
function color(n:E|undefined,p:Record<string,string>,placeholder?:string):string|undefined{
 for(const e of descendants(n)){const k=e.localName,v=attr(e,'val');let rgb=k==='srgbClr'?v:k==='sysClr'?attr(e,'lastClr'):k==='schemeClr'?v==='phClr'?placeholder?.replace('#',''):p[v]??p[aliases[v]]:k==='prstClr'?({black:'000000',white:'FFFFFF'} as Record<string,string>)[v]:undefined;
 if(!rgb||!(/^[0-9a-f]{6}$/i.test(rgb)))continue;
 let c=[0,2,4].map(i=>parseInt(rgb!.slice(i,i+2),16)/255);
 for(const a of children(e)){const f=Number(attr(a,'val'))/100000;if(!Number.isFinite(f))continue;
 if(a.localName==='tint'||a.localName==='shade')c=c.map(x=>x*f+(a.localName==='tint'?1-f:0));
 if(a.localName==='lumMod'||a.localName==='lumOff'){const max=Math.max(...c),min=Math.min(...c),l=(max+min)/2,d=max-min;const next=Math.max(0,Math.min(1,a.localName==='lumMod'?l*f:l+f));const sat=d===0?0:d/(1-Math.abs(2*l-1));const newD=(1-Math.abs(2*next-1))*sat;c=d===0?[next,next,next]:c.map(x=>next+(x-l)*newD/d);}
 }return '#'+c.map(x=>Math.round(Math.max(0,Math.min(1,x))*255).toString(16).padStart(2,'0')).join('').toUpperCase();
 }return undefined;
}
function paint(n:E|undefined,p:Record<string,string>,ph?:string){if(!n)return undefined;if(child(n,'noFill'))return 'none';const solid=child(n,'solidFill');if(solid){if(descendants(solid).some(e=>e.localName==='alpha'&&attr(e,'val')==='0'))return 'none';return color(solid,p,ph)??'unresolved'}if(['gradFill','pattFill','blipFill','grpFill'].some(k=>child(n,k)))return 'unresolved';return undefined;}
function styled(n:E|undefined,style:E|undefined,kind:'fill'|'line',p:Record<string,string>,matrix:E[]){const ref=child(style,kind==='fill'?'fillRef':'lnRef');const ph=color(ref,p);const d=paint(n,p,ph);if(d!==undefined)return d;if(!ref)return !n||kind==='fill'?'none':'unresolved';const idx=Number(attr(ref,'idx'));if(idx===0||kind==='fill'&&idx===1000)return 'none';return matrix[idx-1]?paint(matrix[idx-1],p,ph)??'unresolved':kind==='fill'?ph??'unresolved':'unresolved';}
function vertices(o:DrawingObject){const b=o.bounds_emu,cx=b.x+b.width/2,cy=b.y+b.height/2,a=o.rotation_degrees*Math.PI/180;return [[b.x,b.y],[b.x+b.width,b.y],[b.x+b.width,b.y+b.height],[b.x,b.y+b.height]].map(([x,y])=>({x:(cx+(x-cx)*Math.cos(a)-(y-cy)*Math.sin(a))/EMU,y:(cy+(x-cx)*Math.sin(a)+(y-cy)*Math.cos(a))/EMU}));}
function normalize(objects:DrawingObject[]){
 const pics=objects.filter(o=>o.type==='image');if(pics.length!==1)throw Error('Each sheet must contain exactly one image');const pic=pics[0],v=pic.vertical_geometry,start=v.anchor_y_emu as number|undefined,span=v.anchor_span_emu as number|undefined,saved=v.saved_y_emu as number|undefined,H=pic.bounds_emu.height,origin=pic.bounds_emu.y;
 const reason=pic.anchor!=='twoCellAnchor'||start===undefined||!span||span<=0?'picture has no independent Y span':pic.rotation_degrees%360!==0?'rotated picture':objects.some(o=>o.anchor==='absoluteAnchor')&&saved===undefined?'missing saved picture Y':null;
 for(const o of objects){const g=o.vertical_geometry,b=o.bounds_emu,raw=b.y;if(reason){Object.assign(g,{calibration_status:'unavailable',calibration_reason:reason});continue}
 const st=start!,sp=span!;let y=origin;
 if(o!==pic){if(o.anchor==='absoluteAnchor')y=origin+raw-saved!;else{const a=g.anchor_y_emu as number,os=g.anchor_span_emu as number|undefined;const n=BigInt(a-st)*BigInt(H),d=BigInt(sp);y=origin+roundRatio(n,d);const angle=o.rotation_degrees*Math.PI/180,rotated=Math.abs(b.width*Math.sin(angle))+Math.abs(b.height*Math.cos(angle));if(os!==undefined&&Math.abs(os*H/sp-b.height)>EMU&&Math.abs(os*H/sp-rotated)<=EMU){y=origin+roundRatio(2n*n+BigInt(os)*BigInt(H)-BigInt(b.height)*d,2n*d);g.rotation_anchor='rotated_outer_bounds';}}}
 b.y=y;o.vertices_px=vertices(o);Object.assign(g,{source:o.anchor==='absoluteAnchor'?'absoluteAnchor':'normalized_row_anchor',uncalibrated_y_emu:raw,resolved_y_emu:y,relative_y_emu:y-origin,calibration_status:'applied',calibration_factor:H/sp,picture_anchor_start_emu:st,picture_anchor_end_emu:st+sp,picture_height_emu:H});
 }
}
function layout(body:E|undefined,p:Record<string,string>,fonts:Record<string,string>,style:E|undefined){
 const bp=child(body,'bodyPr'),fontRef=child(style,'fontRef'),family=attr(fontRef,'idx')==='major'?'major':'minor';
 const base={font_family:fonts[family]||'Calibri',east_asian_font:fonts[family+'Ea']||'Microsoft YaHei',font_size_pt:11,color:color(fontRef,p)||'#000000',bold:false,italic:false};
 function runStyle(n:E|undefined,b:typeof base){const f=attr(child(n,'latin'),'typeface'),ea=attr(child(n,'ea'),'typeface'),sz=Number(attr(n,'sz'));return {...b,font_family:fonts[f]||f||b.font_family,east_asian_font:fonts[ea]||ea||b.east_asian_font,font_size_pt:sz>0?sz/100:b.font_size_pt,color:color(n,p)||b.color,bold:n?.hasAttribute('b')?flag(attr(n,'b')):b.bold,italic:n?.hasAttribute('i')?flag(attr(n,'i')):b.italic};}
 const paragraphs=children(body).filter(e=>e.localName==='p').map(e=>{const pr=child(e,'pPr'),defaults=runStyle(child(pr,'defRPr'),base);return {align:attr(pr,'algn')==='ctr'?'center':attr(pr,'algn')==='r'?'right':'left',runs:children(e).filter(v=>['r','fld','br'].includes(v.localName)).map(v=>({...runStyle(child(v,'rPr'),defaults),text:v.localName==='br'?'\n':child(v,'t')?.textContent??''}))}});
 const insets_px=Object.fromEntries([['left','lIns',91440],['right','rIns',91440],['top','tIns',45720],['bottom','bIns',45720]].map(([k,a,f])=>[k,Math.max(0,maybeInt(attr(bp,String(a)))??Number(f))/EMU]));
 return {anchor:attr(bp,'anchor')==='ctr'?'middle':attr(bp,'anchor')==='b'?'bottom':'top',insets_px,paragraphs};
}
export function parsePackage(pkg:Map<string,Buffer>):Sheet[]{
 const book='xl/workbook.xml',root=xml(pkg,book),rels=relationships(pkg,book),themeRel=[...rels.values()].find(r=>r.type.endsWith('/theme'));const themePath=themeRel?.target??'xl/theme/theme1.xml',theme=pkg.has(themePath)?xml(pkg,themePath):undefined;
 const palette={...defaultPalette};for(const e of children(find(theme,'clrScheme'))){const c=color(e,palette);if(c)palette[e.localName]=c.slice(1)}
 const fonts:Record<string,string>={};for(const k of ['major','minor']){const n=find(theme,k+'Font');fonts[k]=attr(child(n,'latin'),'typeface');fonts[k+'Ea']=attr(child(n,'ea'),'typeface');fonts[k==='major'?'+mj-lt':'+mn-lt']=fonts[k];}
 const fills=children(find(theme,'fillStyleLst')),lines=children(find(theme,'lnStyleLst'));
 const sheets:Sheet[]=[];
 for(const s of descendants(root).filter(e=>e.localName==='sheet')){
 const name=attr(s,'name'),rel=rels.get(localAttr(s,'id'));if(!rel||!rel.type.endsWith('/worksheet'))throw Error('Missing worksheet: '+name);
 const rows=new Rows(xml(pkg,rel.target)),objects:DrawingObject[]=[];
 for(const dr of relationships(pkg,rel.target).values()){if(!dr.type.endsWith('/drawing'))continue;const drawing=xml(pkg,dr.target),drels=relationships(pkg,dr.target),p={...palette};const cmap=find(drawing,'overrideClrMapping')??child(drawing,'clrMap');for(const [k,v] of Object.entries(aliases))p[k]=palette[attr(cmap,k)||v];
 for(const anchor of children(drawing)){const kind=anchor.localName;if(!['oneCellAnchor','twoCellAnchor','absoluteAnchor'].includes(kind))continue;
 for(const n of children(anchor).filter(e=>['pic','sp','cxnSp','grpSp','graphicFrame'].includes(e.localName))){
 const nv=find(n,'cNvPr'),label=attr(nv,'name')||'未命名对象';
 try{
 const props=child(n,'spPr')??child(n,'grpSpPr'),xf=n.localName==='graphicFrame'?child(n,'xfrm'):child(props,'xfrm');
 const off=kind==='absoluteAnchor'?child(anchor,'pos'):child(xf,'off'),ext=kind==='absoluteAnchor'?child(anchor,'ext'):child(xf,'ext');
 const x=integer(attr(off,'x')),width=integer(attr(ext,'cx')),height=integer(attr(ext,'cy')),rotation_degrees=integer(attr(xf,'rot')||'0')/60000;if(width<=0||height<=0)throw Error('nonpositive extent');
 let y:number;const g:Record<string,unknown>={saved_y_emu:maybeInt(attr(off,'y')),edit_as:attr(anchor,'editAs')};
 if(kind==='absoluteAnchor'){y=integer(attr(off,'y'));g.source='absoluteAnchor'}else{const st=rows.marker(child(anchor,'from'));if(st===undefined)throw Error('unresolved row anchor Y');y=st;g.source='row_anchor';g.anchor_y_emu=st;const end=rows.marker(child(anchor,'to'));if(kind==='twoCellAnchor'&&end!==undefined&&end>st){const span=end-st,a=rotation_degrees*Math.PI/180,rot=Math.abs(width*Math.sin(a))+Math.abs(height*Math.cos(a));g.anchor_span_emu=span;g.anchor_end_y_emu=end;if(Math.abs(span-height)>EMU&&Math.abs(span-rot)<=EMU){y=roundRatio(BigInt(st+end-height),2n);g.source='rotated_row_anchor';}}}
 g.resolved_y_emu=y;
 const o:DrawingObject={type:n.localName==='pic'?'image':'shape',name:label,anchor:kind,geometry_source:kind==='absoluteAnchor'?kind:'xfrm',bounds_emu:{x,y,width,height},rotation_degrees,width_px:width/EMU,height_px:height/EMU,vertices_px:[],vertical_geometry:g};o.vertices_px=vertices(o);
 if(o.type==='image'){const r=drels.get(localAttr(find(n,'blip'),'embed'));if(!r||!r.type.endsWith('/image')||!r.target.startsWith('xl/media/')||!pkg.has(r.target)||!/\.(png|jpe?g|gif|webp|bmp)$/i.test(r.target))throw Error('missing or unsupported embedded image');o.image_part=r.target;const crop=find(n,'srcRect');o.picture_crop=Object.fromEntries(['l','t','r','b'].map(k=>[k,attr(crop,k)||'0']));}
 else{const preset=attr(child(props,'prstGeom'),'prst').toLowerCase(),nm=label.toLowerCase();o.shape_kind=n.localName!=='sp'?'other':flag(attr(find(n,'cNvSpPr'),'txBox'))?'textbox':preset==='ellipse'?'ellipse':['rect','roundrect','round1samerect','round2samerect'].includes(preset)?'rectangle':child(props,'custGeom')?'other':/^(textbox|文本框)/.test(nm)?'textbox':/^(ellipse|oval|椭圆)/.test(nm)?'ellipse':/^(rectangle|矩形)/.test(nm)?'rectangle':'other';
 const body=child(n,'txBody');o.text=children(body).filter(e=>e.localName==='p').map(e=>descendants(e).filter(v=>v.localName==='t').map(v=>v.textContent??'').join('')).join('\n').trim();
 const clean=(v:string)=>v.replace(/_x000[da]_/gi,'\n').replace(/\r\n?/g,'\n').trim();o.alt_text={description:clean(attr(nv,'descr')),title:clean(attr(nv,'title'))};if(o.shape_kind==='ellipse'){o.time_descriptions={};for(const l of [o.alt_text.description,o.alt_text.title].join('\n').split('\n')){const m=l.match(/(?<!\d)\d{14}(?!\d)/);if(m){const note=l.replace(m[0],'').replaceAll('-','').trim();if(note)o.time_descriptions[m[0]]??=note;}}}
 const style=child(n,'style'),ln=child(props,'ln');o.colors={fill:styled(props,style,'fill',p,fills),outline:styled(ln,style,'line',p,lines)};o.outline_status=o.colors.outline==='none'?'none':o.colors.outline==='unresolved'?'unresolved':'color';if(o.colors.fill==='none')o.colors.fill='无/透明';if(o.colors.outline==='none')o.colors.outline='无/透明';
 const w=maybeInt(attr(ln,'w'))??maybeInt(attr(lines[Number(attr(child(style,'lnRef'),'idx'))-1],'w'));o.outline_width_px=w===undefined?null:Math.max(0,w)/EMU;if(o.shape_kind==='textbox')o.text_layout=layout(body,p,fonts,style);
 }objects.push(o);
 }catch(e){throw Error('Sheet '+name+', object '+label+', '+dr.target+': '+String(e));}
 }}
 }normalize(objects);const rects=rectangleSpecs(objects,worldRectFromEmu);
 for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++)if(rectangleOverlap(rects[i],rects[j]))throw Error('Sheet '+name+': overlapping rectangles '+rects[i].label+' / '+rects[j].label);
 for(const o of objects.filter(o=>o.shape_kind==='ellipse'))if(rects.filter((r:ReturnType<typeof rectangleSpecs>[number])=>ellipseRectangleRelation(o,worldRectFromEmu,r)!=='outside').length>1)throw Error('Sheet '+name+': ellipse intersects multiple rectangles: '+o.name);
 sheets.push({sheet:name,objects});
 }
 if(sheets.length!==2)throw Error('XLSX must contain exactly 2 sheets');return sheets;
}
