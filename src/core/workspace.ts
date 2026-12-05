import type {FilePort} from '../ports/file-port.ts';
export function selectWorkbookPath(fs:FilePort,root:string):string|null{
 if(fs.stat(root)==='missing')return null;
 if(fs.stat(root)!=='directory')throw Error('Invalid assets directory: '+root);
 const entries=fs.listEntries(root);let found:string|null=null;
 for(let i=0;i<entries.length;i++){
  const e=entries[i];
  if(e.kind!=='file'||!(/\.xlsx$/i.test(e.name))||e.name.indexOf('~$')===0||e.name.charAt(0)==='.')continue;
  if(found!==null)throw Error('assets contains multiple XLSX files');
  found=fs.join(root,e.name);
 }
 return found;
}
