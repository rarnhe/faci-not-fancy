import {PageLifecycle} from './lifecycle.ts';
import {createCoreApplication} from './application.ts';
import {selectWorkbookPath} from './workspace.ts';
import {syncWorkspaceNotes} from './notes_service.ts';
import type {FilePort} from '../ports/file-port.ts';
import type {XmlPort} from '../ports/xml-port.ts';
import type {BrowserResources,HttpHandler} from '../ports/http-port.ts';
import type {StartupDiagnostics} from '../shared/performance.ts';
export interface Host {
 fs:FilePort;xml:XmlPort;resources:BrowserResources;
 defaultAssets:string;absolute(path:string):string;environment(name:string):string;
 prepareHttp?(port:number,diagnostics?:StartupDiagnostics):void; cancelHttpPreparation?():void;
 serve(port:number,handle:HttpHandler,ready:(port:number)=>void,shouldStop:()=>boolean,diagnostics?:StartupDiagnostics):void;
 open(url:string):void;log(message:string):void;diagnostics?:StartupDiagnostics;
}
export function runHost(argv:string[],host:Host):string{
 const diagnostics=host.diagnostics;
 if(diagnostics&&(argv.indexOf('--profile')>=0||host.environment('FACI_PROFILE')==='1'))diagnostics.enable();
 let root=host.environment('FACI_ASSETS')||host.defaultAssets;
 let port=Number(host.environment('PORT')||'8888'),noBrowser=host.environment('FACI_NO_BROWSER')==='1',sync=false,check=false,noOpen=false;
 const parse=()=>{
  for(let i=0;i<argv.length;i++){
   const flag=argv[i];
   if(flag==='--sync-notes')sync=true;
   else if(flag==='--check')check=true;
   else if(flag==='--profile')continue;
   else if(flag==='--no-browser')noBrowser=true;
   else if(flag==='--no-open')noOpen=true;
   else if(flag==='--assets'||flag==='--port'){
    const v=argv[++i];if(!v)throw Error('Missing value for '+flag);
    if(flag==='--assets')root=v;else port=Number(v);
   }else throw Error('Unknown argument: '+flag);
  }
 };
 if(diagnostics)diagnostics.measure('arguments.parse',parse);else parse();
 if(!Number.isSafeInteger(port)||port<0||port>65535)throw Error('Invalid port');
 if(sync&&check)throw Error('Choose one mode');
 root=host.absolute(root);
 if(check){
  const select=()=>selectWorkbookPath(host.fs,root),workbook=diagnostics?diagnostics.measure('workspace.select',select):select();
  if(diagnostics)diagnostics.report();
  return workbook?'OK: workbook selected':'OK: blank workspace';
 }
 const lifecycle=new PageLifecycle(!noBrowser);
 if(sync){
  const app=createCoreApplication(root,host.fs,host.xml,host.resources,lifecycle,diagnostics);
  const syncNotes=()=>syncWorkspaceNotes(app.state),rows=diagnostics?diagnostics.measure('notes.sync.command',syncNotes):syncNotes();
  if(diagnostics)diagnostics.report();
  return 'OK: '+rows.length+' note rows';
 }
 // Start native transports before workbook I/O so independent startup work overlaps.
 host.prepareHttp?.(port,diagnostics);
 let app:ReturnType<typeof createCoreApplication>;
 try{app=createCoreApplication(root,host.fs,host.xml,host.resources,lifecycle,diagnostics);}
 catch(e){host.cancelHttpPreparation?.();throw e;}
 const listeningAt=Date.now();
 host.serve(port,app.handle,actual=>{
  if(diagnostics){const elapsed=Date.now()-listeningAt;diagnostics.record('http.ready.total',elapsed);diagnostics.record('http.listen',elapsed);}
  lifecycle.start();
  const url='http://127.0.0.1:'+actual+'/viewer/index.html?rev='+app.state.revision+(diagnostics?.isProfiling()?'&profile=1':'');
  host.log(url);if(diagnostics)diagnostics.report();
  if(!noBrowser&&!noOpen)host.open(url);
 },()=>lifecycle.shouldStop(),diagnostics);
 return 'OK';
}
