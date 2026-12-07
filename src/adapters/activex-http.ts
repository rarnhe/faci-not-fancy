import {base64,utf8} from '../shared/binary.ts';
import {json} from '../core/application.ts';
import type {HttpHandler,HttpRequest,HttpResponse} from '../ports/http-port.ts';
declare const ActiveXObject:any;
declare const __FACI_HTTP_DLL__:string;
declare const __FACI_HTTP_MANIFEST__:string;
declare const __FACI_HTTP_ID__:string;
/**
 * Registration-free, in-process COM HTTP.sys adapter. The native DLL and its
 * x64 manifest are embedded in the standalone JScript host and materialized
 * into a content-versioned per-user cache. No PowerShell,
 * WinHTTP IPC, regsvr32, URL-file serving or auxiliary process is involved.
 */
type Diagnostics={record(name:string,elapsed:number):void};
type NativeTransport={server:any;actCtx:any;port:number;};
let prepared:NativeTransport|null=null;
const prefix=(port:number)=>'http://127.0.0.1:'+port+'/';
/** MSXML converts Base64 directly to a COM byte SAFEARRAY; ADO persists it
 * without JScript byte loops, text encodings or a shell helper. */
function binaryNode(){
 const doc=new ActiveXObject('Msxml2.DOMDocument.6.0');
 const node=doc.createElement('binary');
 node.dataType='bin.base64';
 return node;
}
function writeEmbedded(path:string,encoded:string){
 const node=binaryNode();
 node.text=encoded;
 const stream=new ActiveXObject('ADODB.Stream');
 stream.Type=1;stream.Open();
 try{stream.Write(node.nodeTypedValue);stream.SaveToFile(path,1);}finally{stream.Close();}
}
function equalEmbedded(fso:any,path:string,encoded:string):boolean{
 if(!fso.FileExists(path))return false;
 const file=fso.GetFile(path);
 const size=encoded.length/4*3-(encoded.slice(-2)==='=='?2:encoded.slice(-1)==='='?1:0);
 if(Number(file.Attributes)&1024||Number(file.Size)!==size)return false;
 const stream=new ActiveXObject('ADODB.Stream');
 stream.Type=1;stream.Open();
 try{
  stream.LoadFromFile(path);
  const node=binaryNode();node.nodeTypedValue=stream.Read(-1);
  return String(node.text).replace(/\s/g,'')===encoded;
 }finally{stream.Close();}
}
function ensureDirectory(fso:any,path:string){
 if(!fso.FolderExists(path)){try{fso.CreateFolder(path);}catch(e){if(!fso.FolderExists(path))throw e;}}
 if(Number(fso.GetFolder(path).Attributes)&1024)throw Error('Unexpected reparse point in native HTTP cache: '+path);
}
function extractNativeHttp(diagnostics?:Diagnostics):string{
 const started=Date.now(),fso=new ActiveXObject('Scripting.FileSystemObject');
 const shell=new ActiveXObject('WScript.Shell');
 const local=String(shell.ExpandEnvironmentStrings('%LOCALAPPDATA%'));
 if(!fso.FolderExists(local))throw Error('LOCALAPPDATA directory unavailable for embedded HTTP.sys COM');
 const cache=String(fso.BuildPath(local,'FACInotFancy-http'));
 ensureDirectory(fso,cache);
 const folder=String(fso.BuildPath(cache,__FACI_HTTP_ID__));
 const manifest=String(fso.BuildPath(folder,'WshHttpServer.manifest'));
 const dll=String(fso.BuildPath(folder,'WshHttpServer.dll'));
 const verified=()=>{
  if(!fso.FolderExists(folder))return false;
  if(Number(fso.GetFolder(folder).Attributes)&1024)return false;
  return equalEmbedded(fso,dll,__FACI_HTTP_DLL__)&&equalEmbedded(fso,manifest,__FACI_HTTP_MANIFEST__);
 };
 if(!verified()){
  if(fso.FolderExists(folder))throw Error('Embedded HTTP.sys cache integrity check failed; close FACI and remove '+folder);
  // Publish only a complete pair. Concurrent instances may publish the same
  // version; never overwrite an existing DLL that could be in use.
  const staging=String(fso.BuildPath(cache,'stage-'+fso.GetTempName()));
  fso.CreateFolder(staging);
  try{
   writeEmbedded(String(fso.BuildPath(staging,'WshHttpServer.dll')),__FACI_HTTP_DLL__);
   writeEmbedded(String(fso.BuildPath(staging,'WshHttpServer.manifest')),__FACI_HTTP_MANIFEST__);
   try{fso.MoveFolder(staging,folder);}catch(e){if(!verified())throw e;}
  }finally{if(fso.FolderExists(staging))fso.DeleteFolder(staging,true);}
  if(!verified())throw Error('Embedded HTTP.sys cache extraction failed integrity check: '+folder);
 }
 if(diagnostics)diagnostics.record('http.com.extract',Date.now()-started);
 return manifest;
}
function createNativeTransport(port:number,diagnostics?:Diagnostics):NativeTransport{
 const manifest=extractNativeHttp(diagnostics);
 const activationStarted=Date.now();
 const actCtx=new ActiveXObject('Microsoft.Windows.ActCtx');
 actCtx.Manifest=manifest;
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
export function prepareRegFreeHttp(port:number,diagnostics?:Diagnostics){
 if(prepared)throw Error('HTTP.sys transport already prepared');
 prepared=createNativeTransport(port,diagnostics);
}
export function cancelRegFreeHttpPreparation(){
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
  if(/[\r\n]/.test(value))throw Error('Invalid HTTP response header: '+name);
  headers+=name+': '+value+'\r\n';
 }
 const contentType=response.headers['Content-Type']||'application/octet-stream';
 const sent=req.SendBase64(response.status,base64(response.body),contentType,headers);
 if(!sent)throw Error('HTTP.sys SendBase64 failed');
}
export function serveRegFreeHttp(port:number,handler:HttpHandler,ready:(port:number)=>void,shouldStop:()=>boolean,diagnostics?:Diagnostics){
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
