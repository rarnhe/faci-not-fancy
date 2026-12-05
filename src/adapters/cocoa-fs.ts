import type {FilePort,EntryKind,FileEntry} from '../ports/file-port.ts';
declare const ObjC:any;
declare const $:any;
export function createCocoaFilePort():FilePort{
 ObjC.import('Foundation');
 const manager=$.NSFileManager.defaultManager;
 const ns=(s:string)=>$.NSString.stringWithString(s);
 const unwrap=(v:any):string=>typeof v==='string'?v:String(ObjC.unwrap(v));
 const join=(p:string,n:string)=>p.replace(/\/+$/,'')+'/'+n;
 const stat=(path:string):EntryKind=>{
  const attrs=manager.attributesOfItemAtPathError(ns(path),null);
  if(!attrs)return 'missing';
  const p=ObjC.unwrap(attrs);
  if(!p)return 'missing';
  const t=unwrap(p.NSFileType||p[unwrap($.NSFileType)]);
  return t===unwrap($.NSFileTypeRegular)?'file':t===unwrap($.NSFileTypeDirectory)?'directory':t===unwrap($.NSFileTypeSymbolicLink)?'symlink':'other';
 };
 const readText=(path:string):string=>{
  if(stat(path)!=='file')throw Error('Not a regular file: '+path);
  const data=$.NSData.dataWithContentsOfFile(ns(path));
  if(!data||Number(data.length)>16*1024*1024)throw Error('Invalid text file: '+path);
  const value=$.NSString.alloc.initWithDataEncoding(data,$.NSUTF8StringEncoding);
  if(!value)throw Error('Invalid UTF-8: '+path);
  return unwrap(value);
 };
 return {join,stat,readText,listEntries(path){
  const names=ObjC.unwrap(manager.contentsOfDirectoryAtPathError(ns(path),null));
  if(!Array.isArray(names))throw Error('Cannot enumerate: '+path);
  const out:FileEntry[]=[];
  for(let i=0;i<names.length;i++){const name=unwrap(names[i]);out.push({name,kind:stat(join(path,name))});}
  return out;
 },replaceText(path,content,expected){
  const current=stat(path)==='missing'?null:readText(path);
  if(current!==expected)throw Error('File changed during update: '+path);
  if(!ns(content).writeToFileAtomicallyEncodingError(ns(path),true,$.NSUTF8StringEncoding,null))
   throw Error('Cannot write notes: '+path);
 }};
}
