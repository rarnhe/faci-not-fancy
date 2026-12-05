import type {FilePort,EntryKind,FileEntry} from '../ports/file-port.ts';
declare const ActiveXObject:any;
declare const Enumerator:any;
declare const VBArray:any;
/** WSH uses FSO and ADO, not Node, typed arrays or Web APIs. */
export function createActiveXFilePort():FilePort{
 const fso=new ActiveXObject('Scripting.FileSystemObject');
 const join=(p:string,n:string):string=>String(fso.BuildPath(p,n));
 const stat=(p:string):EntryKind=>{
  if(fso.FileExists(p))return (Number(fso.GetFile(p).Attributes)&1024)?'symlink':'file';
  if(fso.FolderExists(p))return (Number(fso.GetFolder(p).Attributes)&1024)?'symlink':'directory';
  return 'missing';
 };
 const readText=(p:string):string=>{
  if(stat(p)!=='file'||Number(fso.GetFile(p).Size)>16*1024*1024)throw Error('Invalid text file: '+p);
  const s=new ActiveXObject('ADODB.Stream');
  s.Type=2;s.Charset='utf-8';s.Open();
  try{s.LoadFromFile(p);return String(s.ReadText(-1));}finally{s.Close();}
 };
 return {join,stat,readText,
 readBytes(p,max){if(stat(p)!=='file'||Number(fso.GetFile(p).Size)>max)throw Error('Invalid or oversized file: '+p);const s=new ActiveXObject('ADODB.Stream');s.Type=1;s.Open();try{s.LoadFromFile(p);if(Number(s.Size)>max)throw Error('File size limit');return Number(s.Size)===0?[]:new VBArray(s.Read(-1)).toArray();}finally{s.Close();}},
 signature(p){const f=fso.GetFile(p);return String(f.Size)+':'+String(f.DateLastModified)+':'+String(f.DateCreated);},
 newId(){return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.floor(Math.random()*16);return (c==='x'?r:(r&3)|8).toString(16);});},
 listEntries(path){
  const dir=fso.GetFolder(path),out:FileEntry[]=[];
  const append=(collection:any)=>{
   const e=new Enumerator(collection);
   for(;!e.atEnd();e.moveNext()){
    const name=String(e.item().Name);out.push({name,kind:stat(join(path,name))});
   }
  };
  append(dir.Files);append(dir.SubFolders);return out;
 },replaceText(path,content,expected){
  const parent=String(fso.GetParentFolderName(path));
  const tmp=join(parent,String(fso.GetTempName())),backup=join(parent,String(fso.GetTempName()));
  let backed=false,installed=false;
  try{
   const s=new ActiveXObject('ADODB.Stream');
   s.Type=2;s.Charset='utf-8';s.Open();
   try{
    // ADO writes its own UTF-8 BOM.
    s.WriteText(content.charCodeAt(0)===0xfeff?content.slice(1):content);
    s.SaveToFile(tmp,1);
   }finally{s.Close();}
   const current=stat(path)==='missing'?null:readText(path);
   if(current!==expected)throw Error('File changed during update: '+path);
   // FSO cannot atomically replace an existing file. Preserve a recoverable
   // backup until replacement succeeds; never delete the only good copy.
   if(current!==null){fso.MoveFile(path,backup);backed=true;}
   fso.MoveFile(tmp,path);installed=true;
  }finally{
   if(backed&&!installed&&!fso.FileExists(path)){fso.MoveFile(backup,path);backed=false;}
   if(installed&&backed&&fso.FileExists(backup))fso.DeleteFile(backup,true);
   if(fso.FileExists(tmp))fso.DeleteFile(tmp,true);
  }
 }};
}
