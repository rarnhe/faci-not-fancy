import type {FilePort} from '../ports/file-port.ts';
import {validTimestamp} from './notes.ts';
import {ellipseRectangleRelation,worldRectFromEmu} from '../shared/cad_geometry.ts';
import type {Sheet,DrawingObject,Axis,Catalog,MeasurementKey} from '../shared/types.ts';
const axes:Axis[]=['X','Y','Z'];
function matches(s:string,re:RegExp,group:number,accept?:(m:RegExpExecArray)=>boolean){const out:string[]=[];let m:RegExpExecArray|null;while((m=re.exec(s))!==null){if(!accept||accept(m))out.push(m[group]);}return out;}
const stamps=(s:string)=>matches(s,/_(\d{14})/g,1,m=>s.charAt(m.index+15)==='_');
const csvStamps=(s:string)=>matches(s,/\d{14}/g,0,m=>!/\d/.test(s.charAt(m.index-1))&&!/\d/.test(s.charAt(m.index+14)));
const directions=(s:string)=>matches(s,/\+([XYZ])/gi,1,m=>(m.index===0||/[_-]/.test(s.charAt(m.index-1)))&&/[_.-]/.test(s.charAt(m.index+2))).map(x=>x.toUpperCase());
export function timestampSeconds(s:string):number|undefined{
 if(!validTimestamp(s))return;
 const date=new Date(0);date.setUTCFullYear(Number(s.slice(0,4)),Number(s.slice(4,6))-1,Number(s.slice(6,8)));date.setUTCHours(Number(s.slice(8,10)),Number(s.slice(10,12)),Number(s.slice(12)),0);return date.getTime()/1000;
}
export function csvRank(file:string,date:string){const t=timestampSeconds(date);if(t===undefined)return;const d=csvStamps(file).map(timestampSeconds).filter((v):v is number=>v!==undefined).map(v=>t-v).filter(v=>v>=0&&v<60);return d.length?Math.min(...d):undefined;}
export function companionKey(file:string,psd=false){let s=file.replace(/\d{14}/g,(m,index)=>!(/\d/.test(file.charAt(index-1)))&&!(/\d/.test(file.charAt(index+14)))?'':m);if(psd){const all=matches(s,/PSD/gi,0,m=>!/[A-Za-z0-9]/.test(s.charAt(m.index-1))&&!/[A-Za-z0-9]/.test(s.charAt(m.index+3)));if(all.length!==1)return;s=s.replace(/PSD/gi,(m,index)=>!/[A-Za-z0-9]/.test(s.charAt(index-1))&&!/[A-Za-z0-9]/.test(s.charAt(index+3))?'Time':m);}return s.toLowerCase();}
const compare=(a:string,b:string)=>a.toLowerCase()<b.toLowerCase()?-1:a.toLowerCase()>b.toLowerCase()?1:a<b?-1:a>b?1:0;
export function selectCsv(files:string[],date:string,axis:Axis){const ranked=files.filter(f=>directions(f).includes(axis)).map(f=>({f,d:csvRank(f,date)})).filter((v):v is {f:string;d:number}=>v.d!==undefined).sort((a,b)=>a.d-b.d||compare(a.f,b.f));const exact=ranked.filter(x=>x.d===0).map(x=>x.f);const expected=exact.map(f=>companionKey(f,true)).filter(Boolean);const earlier=ranked.find(x=>x.d>0&&expected.indexOf(companionKey(x.f))>=0);return [...exact,...(earlier?[earlier.f]:[])];}
export const validName=(s:string)=>!!s&&s!=='.'&&s!=='..'&&!/[\\/:\x00]/.test(s);
export function nameMatches(file:string,id:string){if(!id)return false;const lower=file.toLowerCase(),needle=id.toLowerCase();let i=lower.indexOf(needle);while(i>=0){if(!/[a-z0-9]/i.test(file[i-1]??'')&&!/[a-z0-9]/i.test(file[i+id.length]??''))return true;i=lower.indexOf(needle,i+1)}return false;}
const url=(folder:string,f:string)=>'/viewer/assets/'+encodeURIComponent(folder)+'/'+encodeURIComponent(f);
function spec(o:DrawingObject){const rect=worldRectFromEmu(o);return {rect,centerX:rect.x+rect.width/2,centerY:rect.y-rect.height/2,depth:0,label:o.text||o.name};}
export function catalog(root:string,sheets:Sheet[],i:number,j:number,fs:FilePort):Catalog{
 const sheet=sheets[i],o=sheet?.objects[j];if(!o||o.shape_kind!=='ellipse')throw Error('Unknown ellipse');const objs=sheet.objects;
 const parents=objs.filter(v=>v.shape_kind==='textbox'&&ellipseRectangleRelation(o,worldRectFromEmu,spec(v))==='inside').sort((a,b)=>a.bounds_emu.width*a.bounds_emu.height-b.bounds_emu.width*b.bounds_emu.height);
 const rects=objs.filter(v=>v.shape_kind==='rectangle'&&ellipseRectangleRelation(o,worldRectFromEmu,spec(v))!=='outside');if(rects.length>1)throw Error('Multiple rectangles');
 const rect=rects[0],folder=parents[0]?.text?.trim()??'',rectangle=rect?.text?.trim()??'',ellipse=o.text?.trim()||o.name,search_identifier=rect?rectangle:folder;
 const out:Catalog={folder,sheet:sheet.sheet,rectangle,ellipse,identifier:rect?rectangle:ellipse,search_identifier,target_kind:rect?'rectangle':'ellipse',dates:[],pairs:{},csv_files:{},time_descriptions:{}};
 if(!validName(folder)||!search_identifier)return out;
 const dir=fs.join(root,folder);if(fs.stat(dir)!=='directory')return out;
 const names=fs.listEntries(dir).filter(e=>e.kind==='file'&&nameMatches(e.name,search_identifier)).map(e=>e.name).sort(compare);
 const svgs=names.filter(f=>/\.svg$/i.test(f)),csvs=names.filter(f=>/\.csv$/i.test(f));
 out.dates=svgs.flatMap(stamps).filter((s,i,all)=>timestampSeconds(s)!==undefined&&all.indexOf(s)===i).sort();
 for(const date of out.dates){out.pairs[date]={};out.csv_files[date]={};for(const axis of axes){const found=svgs.filter(f=>stamps(f).includes(date)&&directions(f).includes(axis));const psd=found.filter(f=>/_PSD\.svg$/i.test(f)),oct=found.filter(f=>/_1-3-Octave\.svg$/i.test(f));if(psd.length!==1||oct.length!==1)continue;out.pairs[date][axis]={psd:url(folder,psd[0]),octave:url(folder,oct[0])};out.csv_files[date][axis]=selectCsv(csvs,date,axis).map(f=>({name:f,url:url(folder,f)}));}}
 return out;
}
export function keyFor(c:Catalog,timestamp:string,axis:Axis){const k:MeasurementKey={folder:c.folder,match:c.search_identifier,timestamp,axis};return JSON.stringify(k);}
export function parseMeasurementKey(raw:unknown):MeasurementKey {
 if(typeof raw!=='string')throw Error('invalid key');
 const k=JSON.parse(raw);
 if(!k||typeof k!=='object'||Object.keys(k).length!==4||
    typeof k.folder!=='string'||!validName(k.folder)||typeof k.match!=='string'||!k.match.trim()||
    typeof k.timestamp!=='string'||!validTimestamp(k.timestamp)||!axes.includes(k.axis))throw Error('invalid key');
 return {folder:k.folder,match:k.match,timestamp:k.timestamp,axis:k.axis};
}

export function csvFilesForKey(root:string,sheets:Sheet[],raw:string,fs:FilePort){
 const key=parseMeasurementKey(raw);
 for(let i=0;i<sheets.length;i++)for(let j=0;j<sheets[i].objects.length;j++){if(sheets[i].objects[j].shape_kind!=='ellipse')continue;const c=catalog(root,sheets,i,j,fs);if(c.folder===key.folder&&c.search_identifier===key.match&&c.pairs[key.timestamp]?.[key.axis])return c.csv_files[key.timestamp]?.[key.axis]??[];}return [];
}
