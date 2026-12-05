import * as fs from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {FilePort,EntryKind} from '../ports/file-port.ts';
function kind(s:fs.Stats|fs.Dirent):EntryKind{return s.isSymbolicLink()?'symlink':s.isDirectory()?'directory':s.isFile()?'file':'other';}
export function createNodeFilePort():FilePort{
 const stat=(path:string):EntryKind=>{try{return kind(fs.lstatSync(path));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return 'missing';throw e;}};
 const readText=(path:string)=>{if(stat(path)!=='file'||fs.statSync(path).size>16*1024*1024)throw Error('Invalid text file: '+path);return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(path));};
 return {join,stat,
  readBytes(path,max){if(stat(path)!=='file'||fs.statSync(path).size>max)throw Error('Invalid or oversized file: '+path);return fs.readFileSync(path);},
  signature(path){const s=fs.lstatSync(path,{bigint:true});return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');},
  newId:randomUUID,
  listEntries(path){return fs.readdirSync(path,{withFileTypes:true}).map(e=>({name:e.name,kind:kind(e)}));},readText,
  replaceText(path,content,expected){
   const tmp=path+'.'+randomUUID()+'.tmp';
   try{
    fs.writeFileSync(tmp,content,{encoding:'utf8',flag:'wx'});
    const current=stat(path)==='missing'?null:readText(path);
    if(current!==expected)throw Error('File changed during update: '+path);
    fs.renameSync(tmp,path);
   }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
  }
 };
}
