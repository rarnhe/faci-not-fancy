import {base64,utf8} from '../shared/binary.ts';
import {json} from '../core/application.ts';
import type {HttpHandler,HttpRequest,HttpResponse} from '../ports/http-port.ts';
declare const ActiveXObject:any;
declare const WScript:any;
/**
 * Registration-free, in-process COM HTTP.sys adapter. The native DLL and its
 * x64 manifest live beside the standalone JScript host. No PowerShell,
 * WinHTTP IPC, regsvr32, URL-file serving or auxiliary process is involved.
 */
type Diagnostics={record(name:string,elapsed:number):void};
type NativeTransport={server:any;actCtx:any;port:number;};
let prepared:NativeTransport|null=null;
const prefix=(port:number)=>'http://127.0.0.1:'+port+'/';
function createNativeTransport(port:number,diagnostics?:Diagnostics):NativeTransport{
 const fso=new ActiveXObject('Scripting.FileSystemObject');
 const directory=String(fso.GetParentFolderName(WScript.ScriptFullName));
 const manifest=String(fso.BuildPath(directory,'WshHttpServer.manifest'));
 const dll=String(fso.BuildPath(directory,'WshHttpServer.dll'));
 if(!fso.FileExists(manifest)||!fso.FileExists(dll))
  throw Error('RegFree COM HTTP.sys requires WshHttpServer.dll and WshHttpServer.manifest beside the JScript file');
 const activationStarted=Date.now();
 const actCtx=new ActiveXObject('Microsoft.Windows.ActCtx');
 actCtx.Manifest=String(fso.GetAbsolutePathName(manifest));
 const server=actCtx.CreateObject('WshHttpServer.Server');
 if(diagnostics)diagnostics.record('http.com.activation',Date.now()-activationStarted);
 const bindStarted=Date.now();
 let selected=port;
 if(port===0){
  let lastError='';
  for(let attempt=0;attempt<24;attempt++){
   selected=49152+Math.floor(Math.random()*16384);
   try{server.Start(prefix(selected));lastError='';break;}
   catch(e){lastError=String(e);}
  }
  if(lastError)throw Error('Cannot bind HTTP.sys random loopback port: '+lastError);
 }else{
  try{server.Start(prefix(port));}
  catch(e){throw Error('HTTP.sys cannot bind '+prefix(port)+'; check URL ACL (netsh http add urlacl): '+String(e));}
 }
 if(diagnostics)diagnostics.record('http.http_sys.bind',Date.now()-bindStarted);
 if(!server.IsRunning)throw Error('RegFree COM HTTP.sys server did not enter running state');
 return {actCtx,server,port:selected};
}
export function prepareActiveXHttp(port:number,diagnostics?:Diagnostics){
 if(prepared)throw Error('HTTP.sys transport already prepared');
 prepared=createNativeTransport(port,diagnostics);
}
export function cancelActiveXHttpPreparation(){
 const active=prepared;prepared=null;
 if(active)active.server.Stop();
}
function requestFromCom(req:any):HttpRequest{
 const headers:{[key:string]:string}={};
 const host=String(req.Host||''),origin=String(req.Origin||'');
 const contentType=String(req.ContentType||''),generation=String(req.CadGeneration||'');
 if(host)headers.host=host;
 if(origin)headers.origin=origin;
 if(contentType)headers['content-type']=contentType;
 if(generation)headers['x-cad-generation']=generation;
 return {method:String(req.Method),url:String(req.RawUrl),headers,body:utf8(String(req.Body||''))};
}
const forwardedResponseHeaders=['Cache-Control','X-Content-Type-Options','Cross-Origin-Resource-Policy','Content-Security-Policy','Location'];
function sendResponse(req:any,response:HttpResponse){
 let headers='';
 for(const name of forwardedResponseHeaders){
  const value=response.headers[name];
  if(value===undefined)continue;
  if(/[\\r\\n]/.test(value))throw Error('Invalid HTTP response header: '+name);
  headers+=name+': '+value+'\\r\\n';
 }
 const contentType=response.headers['Content-Type']||'application/octet-stream';
 const sent=req.SendBase64(response.status,base64(response.body),contentType,headers);
 if(!sent)throw Error('HTTP.sys SendBase64 failed');
}
export function serveActiveXHttp(port:number,handler:HttpHandler,ready:(port:number)=>void,shouldStop:()=>boolean,diagnostics?:Diagnostics){
 const active=prepared||createNativeTransport(port,diagnostics);
 prepared=null;
 const server=active.server;
 try{
  ready(active.port);
  while(server.IsRunning&&!shouldStop()){
   const req=server.NextRequest(250);
   if(!req)continue;
   let response:HttpResponse;
   try{response=handler(requestFromCom(req));}
   catch(e){response=json({error:String(e)},400);}
   sendResponse(req,response);
  }
 }finally{server.Stop();}
}
