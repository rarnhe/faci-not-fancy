import type {FilePort} from '../ports/file-port.ts';
import {selectWorkbookPath} from './workspace.ts';
import {parseNotes,notesPath,syncNotes} from './notes.ts';
export interface NativeHost {
 fs:FilePort;
 releaseDir:string;
 absolute(path:string):string;
 environment(name:string):string;
 temporaryPath():string;
 removeTemp(path:string):void;
 invoke(executable:string,args:string[]):number;
}
export function runNativeHost(argv:string[],host:NativeHost):string{
 let root=host.environment('FACI_ASSETS')||host.fs.join(host.releaseDir,'assets');
 let node=host.environment('FACI_NODE')||'node',sync=false,check=false;
 for(let i=0;i<argv.length;i++){
  const flag=argv[i];
  if(flag==='--sync-notes')sync=true;
  else if(flag==='--check')check=true;
  else if(flag==='--assets'||flag==='--node'){
   const value=argv[++i];if(!value)throw Error('Missing value for '+flag);
   if(flag==='--assets')root=value;else node=value;
  }else throw Error('Unknown option: '+flag);
 }
 if(sync&&check)throw Error('Choose one mode');
 root=host.absolute(root);
 const workbook=selectWorkbookPath(host.fs,root);
 if(check)return workbook?'OK: workbook selected':'OK: blank workspace';
 const main=host.fs.join(host.releaseDir,'main.js');
 if(host.fs.stat(main)!=='file')throw Error('Missing bundled Node HTTP service: '+main);
 if(!sync){
  const status=host.invoke(node,[main,'--assets',root]);
  if(status!==0)throw Error('Node HTTP service exit '+status);
  return 'OK';
 }
 if(!workbook)return 'OK: no workbook';
 // Geometry and ZIP parsing stay in the Node companion. CSV read, merge,
 // sorting and replacement use this actual native host's FilePort.
 const temp=host.temporaryPath();
 try{
  const status=host.invoke(node,[main,'--assets',root,'--discover-notes',temp]);
  if(status!==0)throw Error('Discovery failed: '+status);
  const keys=parseNotes(host.fs.readText(temp));
  const rows=syncNotes(host.fs,notesPath(workbook),keys);
  return 'OK: '+rows.length+' note rows';
 }finally{host.removeTemp(temp);}
}
