import {PageLifecycle} from './lifecycle.ts';
import {createCoreApplication} from './application.ts';
import {selectWorkbookPath} from './workspace.ts';
import {syncWorkspaceNotes} from './notes_service.ts';
import type {FilePort} from '../ports/file-port.ts';
import type {XmlPort} from '../ports/xml-port.ts';
import type {BrowserResources,HttpHandler} from '../ports/http-port.ts';
export interface Host {
 fs:FilePort;xml:XmlPort;resources:BrowserResources;
 defaultAssets:string;absolute(path:string):string;environment(name:string):string;
 serve(port:number,handle:HttpHandler,ready:(port:number)=>void,shouldStop:()=>boolean):void;
 open(url:string):void;log(message:string):void;
}
export function runHost(argv:string[],host:Host):string{
 let root=host.environment('FACI_ASSETS')||host.defaultAssets;
 let port=Number(host.environment('PORT')||'8888'),noBrowser=host.environment('FACI_NO_BROWSER')==='1',sync=false,check=false,noOpen=false;
 for(let i=0;i<argv.length;i++){
  const flag=argv[i];if(flag==='--sync-notes')sync=true;else if(flag==='--check')check=true;else if(flag==='--no-browser')noBrowser=true;else if(flag==='--no-open')noOpen=true;
  else if(flag==='--assets'||flag==='--port'){const v=argv[++i];if(!v)throw Error('Missing value for '+flag);if(flag==='--assets')root=v;else port=Number(v);}
  else throw Error('Unknown argument: '+flag);
 }
 if(!Number.isSafeInteger(port)||port<0||port>65535)throw Error('Invalid port');
 if(sync&&check)throw Error('Choose one mode');
 root=host.absolute(root);const workbook=selectWorkbookPath(host.fs,root);
 if(check)return workbook?'OK: workbook selected':'OK: blank workspace';
 const lifecycle=new PageLifecycle(!noBrowser);
 const app=createCoreApplication(root,host.fs,host.xml,host.resources,lifecycle);
 if(sync)return 'OK: '+syncWorkspaceNotes(app.state).length+' note rows';
 host.serve(port,app.handle,actual=>{
  lifecycle.start();
  const url='http://127.0.0.1:'+actual+'/viewer/index.html?rev='+app.state.revision;
  host.log(url);if(!noBrowser&&!noOpen)host.open(url);
 },()=>lifecycle.shouldStop());
 return 'OK';
}
