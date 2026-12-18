import {base64,sha256,utf8} from '../shared/binary.ts';
import {json} from '../core/application.ts';
import type {HttpHandler,HttpRequest,HttpResponse} from '../ports/http-port.ts';
import {WSH_HTTP_CLSID,WSH_HTTP_CSHARP_SOURCE,WSH_HTTP_PROGID,buildWshHttpIlSource,buildWshHttpManifest,type WshArch} from './activex-http-source.ts';
declare const ActiveXObject:any;
/** Registration-free in-process COM HTTP adapter. Uses an explicit manifest,
 * an adjacent external manifest+DLL pair, or a .NET Framework 4.x compiled
 * and SHA-256 cached TcpListener COM component under %LOCALAPPDATA%.
 */
type Diagnostics={
 record(name:string,elapsed:number):void;
 isProfiling?():boolean;
 recordDeferred?(name:string,value:number,unit?:string):void;
 measureDeferred?<T>(name:string,work:()=>T):T;
};
type NativeTransport={server:any;actCtx:any;port:number;};
let prepared:NativeTransport|null=null;
const prefix=(port:number)=>'http://127.0.0.1:'+port+'/';
function hostArch(env:any):WshArch{
 return String(env.Item('PROCESSOR_ARCHITECTURE')||'').toLowerCase()==='x86'?'x86':'amd64';
}
function quoteWinArg(value:string):string{
 const s=String(value);
 return s.length&&!/[ \t"]/.test(s)?s:'"'+s.replace(/"/g,'\\"')+'"';
}
function ensureFolder(fso:any,folderPath:string){
 if(fso.FolderExists(folderPath))return;
 const parent=String(fso.GetParentFolderName(folderPath));
 if(parent&&!fso.FolderExists(parent))ensureFolder(fso,parent);
 if(!fso.FolderExists(folderPath))fso.CreateFolder(folderPath);
}
function writeAsciiFile(fso:any,filePath:string,content:string){
 const file=fso.CreateTextFile(filePath,true,false);
 try{file.Write(content);}finally{file.Close();}
}
function runWithLogOnFailure(fso:any,shell:any,env:any,cmd:string,logPath:string,label:string){
 const status=Number(shell.Run(cmd,0,true));
 if(status===0)return;
 let detail='';
 try{
  const comspec=String(env.Item('COMSPEC')||'cmd.exe');
  shell.Run(quoteWinArg(comspec)+' /d /s /c "'+cmd+' >'+quoteWinArg(logPath)+' 2>&1"',0,true);
  if(fso.FileExists(logPath)){
   const reader=fso.OpenTextFile(logPath,1,false);
   try{detail=String(reader.ReadAll()||'');}finally{reader.Close();}
  }
 }catch(_){}
 throw Error(label+' failed (exit='+status+'): '+detail.slice(-1500));
}
function hasCachedBundle(fso:any,dir:string):boolean{
 return fso.FolderExists(dir)
  &&fso.FileExists(fso.BuildPath(dir,'WshHttpServer.manifest'))
  &&fso.FileExists(fso.BuildPath(dir,'WshHttpServer.dll'))
  &&fso.FileExists(fso.BuildPath(dir,'WshHttpServer.core.dll'));
}
function ensureDotNetManifest(fso:any,shell:any,env:any,arch:WshArch):string{
 const winDir=String(env.Item('WINDIR')||env.Item('SystemRoot')||'C:\\Windows');
 const fwRel=arch==='x86'?'Microsoft.NET\\Framework\\v4.0.30319':'Microsoft.NET\\Framework64\\v4.0.30319';
 const fwDir=String(fso.BuildPath(winDir,fwRel));
 const cscExe=String(fso.BuildPath(fwDir,'csc.exe'));
 const ilasmExe=String(fso.BuildPath(fwDir,'ilasm.exe'));
 if(!fso.FileExists(cscExe)||!fso.FileExists(ilasmExe))
  throw Error('.NET Framework 4.x (csc.exe + ilasm.exe) not found in '+fwDir);
 const ilSource=buildWshHttpIlSource(arch);
 const manifestXml=buildWshHttpManifest(arch);
 const hash=sha256(utf8(WSH_HTTP_CSHARP_SOURCE+'\n'+ilSource+'\n'+manifestXml)).slice(0,16);
 const localAppData=String(env.Item('LOCALAPPDATA')||'');
 const tempDir=String(env.Item('TEMP')||fso.GetSpecialFolder(2));
 const baseRoot=localAppData||tempDir;
 const appCacheDir=String(fso.BuildPath(baseRoot,'faci-not-fancy'));
 ensureFolder(fso,appCacheDir);
 const targetDir=String(fso.BuildPath(appCacheDir,'http-'+arch+'-'+hash));
 const targetManifest=String(fso.BuildPath(targetDir,'WshHttpServer.manifest'));
 if(hasCachedBundle(fso,targetDir))return targetManifest;
 const stamp=String(new Date().getTime())+'-'+String(Math.floor(Math.random()*1000000));
 const tmpDir=String(fso.BuildPath(appCacheDir,'tmp-'+arch+'-'+stamp));
 ensureFolder(fso,tmpDir);
 const csPath=String(fso.BuildPath(tmpDir,'WshHttpServer.cs'));
 const ilPath=String(fso.BuildPath(tmpDir,'WshHttpServer.il'));
 const rspPath=String(fso.BuildPath(tmpDir,'csc.rsp'));
 const logPath=String(fso.BuildPath(tmpDir,'compile.log'));
 const tmpCore=String(fso.BuildPath(tmpDir,'WshHttpServer.core.dll'));
 const tmpDll=String(fso.BuildPath(tmpDir,'WshHttpServer.dll'));
 const tmpManifest=String(fso.BuildPath(tmpDir,'WshHttpServer.manifest'));
 try{
  writeAsciiFile(fso,csPath,WSH_HTTP_CSHARP_SOURCE);
  writeAsciiFile(fso,ilPath,ilSource);
  writeAsciiFile(fso,tmpManifest,manifestXml);
  const cscArgs=[
   '/noconfig',
   '/nologo',
   '/optimize+',
   '/target:library',
   '/platform:'+(arch==='x86'?'x86':'x64'),
   '/r:System.dll',
   '/out:'+tmpCore,
   csPath
  ];
  writeAsciiFile(fso,rspPath,cscArgs.map(quoteWinArg).join('\r\n'));
  const cscCmd=quoteWinArg(cscExe)+' '+quoteWinArg('@'+rspPath);
  runWithLogOnFailure(fso,shell,env,cscCmd,logPath,'csc.exe');
  if(!fso.FileExists(tmpCore))throw Error('csc.exe did not emit '+tmpCore);
  const ilasmArgs=[
   quoteWinArg(ilasmExe),
   '/nologo',
   '/quiet',
   '/dll',
   ...(arch==='amd64'?['/pe64','/x64']:[]),
   quoteWinArg('/out:'+tmpDll),
   quoteWinArg(ilPath)
  ];
  runWithLogOnFailure(fso,shell,env,ilasmArgs.join(' '),logPath,'ilasm.exe');
  if(!fso.FileExists(tmpDll))throw Error('ilasm.exe did not emit '+tmpDll);
  for(const tempFile of [csPath,ilPath,rspPath,logPath]){
   try{if(fso.FileExists(tempFile))fso.DeleteFile(tempFile,true);}catch(_){}
  }
  try{
   if(!hasCachedBundle(fso,targetDir))fso.MoveFolder(tmpDir,targetDir);
  }catch(e){
   if(!hasCachedBundle(fso,targetDir))throw e;
  }
  if(!hasCachedBundle(fso,targetDir))throw Error('Failed to materialize cached .NET HTTP COM component: '+targetDir);
  return targetManifest;
 }finally{
  try{if(fso.FolderExists(tmpDir))fso.DeleteFolder(tmpDir,true);}catch(_){}
 }
}
function resolveHttpManifest(fso:any,shell:any,env:any,explicitManifest:string,scriptDir:string,arch:WshArch,diagnostics?:Diagnostics):string{
 const started=Date.now();
 let resolved='';
 if(explicitManifest){
  resolved=explicitManifest;
 }else{
  if(scriptDir){
   const adjManifest=String(fso.BuildPath(scriptDir,'WshHttpServer.manifest'));
   const adjDll=String(fso.BuildPath(scriptDir,'WshHttpServer.dll'));
   if(fso.FileExists(adjManifest)&&fso.FileExists(adjDll))resolved=adjManifest;
  }
  if(!resolved)resolved=ensureDotNetManifest(fso,shell,env,arch);
 }
 if(diagnostics)diagnostics.record('http.dotnet.compile',Date.now()-started);
 return resolved;
}
function validateNativeManifest(path:string,arch:WshArch,diagnostics?:Diagnostics):string{
 const started=Date.now(),fso=new ActiveXObject('Scripting.FileSystemObject');
 if(!path)throw Error('HTTP requires a WshHttpServer.manifest path');
 const manifest=String(fso.GetAbsolutePathName(path));
 if(!/\.manifest$/i.test(manifest)||!fso.FileExists(manifest))throw Error('HTTP manifest not found: '+manifest);
 const parentDir=String(fso.GetParentFolderName(manifest));
 const dll=String(fso.BuildPath(parentDir,'WshHttpServer.dll'));
 if(!fso.FileExists(dll))throw Error('HTTP DLL not found beside manifest: '+dll);
 const coreDll=String(fso.BuildPath(parentDir,'WshHttpServer.core.dll'));
 const filesToCheck=fso.FileExists(coreDll)?[manifest,dll,coreDll]:[manifest,dll];
 for(const file of filesToCheck){
  if(Number(fso.GetFile(file).Attributes)&1024)throw Error('Unexpected reparse point in native HTTP component: '+file);
 }
 const doc=new ActiveXObject('Msxml2.DOMDocument.6.0');
 doc.async=false;doc.resolveExternals=false;doc.validateOnParse=false;
 doc.setProperty('ProhibitDTD',true);
 doc.setProperty('SelectionNamespaces',"xmlns:a='urn:schemas-microsoft-com:asm.v1'");
 if(!doc.load(manifest))throw Error('Invalid HTTP manifest XML: '+manifest);
 const identity=doc.selectSingleNode('/a:assembly/a:assemblyIdentity');
 const files=doc.selectNodes('/a:assembly/a:file');
 const entry=doc.selectSingleNode('/a:assembly/a:file/a:comClass');
 const archLabel=arch==='amd64'?'x64':'x86';
 if(!identity||String(identity.getAttribute('name'))!=='WshHttpServer'||String(identity.getAttribute('processorArchitecture')||'').toLowerCase()!==arch||
    Number(files.length)!==1||String(files.item(0).getAttribute('name'))!=='WshHttpServer.dll'||
    Number(doc.selectNodes('/a:assembly/a:file/a:comClass').length)!==1||!entry||
    String(entry.getAttribute('progid'))!==WSH_HTTP_PROGID||
    String(entry.getAttribute('clsid')).toUpperCase()!==WSH_HTTP_CLSID||
    Number(doc.selectNodes('/a:assembly/*').length)!==2||Number(files.item(0).selectNodes('*').length)!==1)
  throw Error('Invalid '+archLabel+' WshHttpServer manifest identity: '+manifest);
 if(diagnostics)diagnostics.record('http.com.manifest',Date.now()-started);
 return manifest;
}
function createNativeTransport(manifestPath:string,port:number,diagnostics?:Diagnostics,scriptDir=''):NativeTransport{
 const fso=new ActiveXObject('Scripting.FileSystemObject'),shell=new ActiveXObject('WScript.Shell'),env=shell.Environment('PROCESS');
 const arch=hostArch(env);
 const resolvedPath=resolveHttpManifest(fso,shell,env,manifestPath,scriptDir,arch,diagnostics);
 const manifest=validateNativeManifest(resolvedPath,arch,diagnostics);
 const activationStarted=Date.now();
 const actCtx=new ActiveXObject('Microsoft.Windows.ActCtx');
 actCtx.Manifest=manifest;
 const server=actCtx.CreateObject(WSH_HTTP_PROGID);
 if(diagnostics)diagnostics.record('http.com.activation',Date.now()-activationStarted);
 const bindStarted=Date.now();
 let selected=port;
 if(port===0){
  try{
   server.Start(prefix(0));
   const bound=Number(server.BoundPort||0);
   if(!Number.isFinite(bound)||bound<=0||bound>65535)throw Error('Server did not report a bound loopback port');
   selected=bound;
  }catch(zeroErr){
   let lastError=String(zeroErr);
   for(let attempt=0;attempt<24;attempt++){
    selected=49152+Math.floor(Math.random()*16384);
    try{server.Start(prefix(selected));lastError='';break;}
    catch(e){lastError=String(e);}
   }
   if(lastError)throw Error('Cannot bind loopback port: '+lastError);
  }
 }else{
  try{server.Start(prefix(port));}
  catch(e){throw Error('Cannot bind '+prefix(port)+': '+String(e));}
 }
 if(diagnostics)diagnostics.record('http.tcp.bind',Date.now()-bindStarted);
 if(!server.IsRunning)throw Error('RegFree COM HTTP server did not enter running state');
 return {actCtx,server,port:selected};
}
export function prepareRegFreeHttp(manifestPath:string,port:number,diagnostics?:Diagnostics,scriptDir=''){
 if(prepared)throw Error('HTTP transport already prepared');
 prepared=createNativeTransport(manifestPath,port,diagnostics,scriptDir);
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
export function sendResponse(req:any,response:HttpResponse,diagnostics?:Diagnostics,requestId?:number,requestUrl?:string){
 const profiling=!!diagnostics?.isProfiling?.();
 const started=Date.now();
 const timed=<T>(name:string,work:()=>T):T=>profiling&&diagnostics?.measureDeferred?diagnostics.measureDeferred(name,work):work();
 const headers=timed('http.response.headers.prepare',()=>{
 let headers='';
 for(const name of forwardedResponseHeaders){
  const value=response.headers[name];
  if(value===undefined)continue;
  if(/[\r\n]/.test(value))throw Error('Invalid HTTP response header: '+name);
  headers+=name+': '+value+'\r\n';
 }
 return headers;
 });
 const contentType=response.headers['Content-Type']||'application/octet-stream';
 const mode=response.body.kind;
 const bytesPayload=response.body.kind==='bytes'?response.body.data:null;
 const encoded=bytesPayload!==null?timed('http.response.base64.encode',()=>base64(bytesPayload)):null;
 const sent=timed('http.response.com.send',()=>mode==='text'
  ?req.SendText(response.status,response.body.data,contentType,headers)
  :req.SendBase64(response.status,mode==='base64'?response.body.data:encoded,contentType,headers));
 if(profiling){
  diagnostics?.recordDeferred?.('http.response.total.'+mode,Date.now()-started);
  const size=response.body.data.length;
  diagnostics?.recordDeferred?.('http.request.'+requestId+' response '+mode+' status='+response.status+' path='+JSON.stringify((requestUrl||'').split('?')[0]),size,mode==='bytes'?'bytes':'chars');
 }
 if(!sent)throw Error('HTTP response failed: '+mode);
}
export function serveRegFreeHttp(manifestPath:string,port:number,handler:HttpHandler,ready:(port:number)=>void,shouldStop:()=>boolean,diagnostics?:Diagnostics,scriptDir=''){
 const active=prepared||createNativeTransport(manifestPath,port,diagnostics,scriptDir);
 prepared=null;
 const server=active.server;
 try{
  let requestId=0;
  ready(active.port);
  while(server.IsRunning&&!shouldStop()){
   const req=server.NextRequest(250);
   if(!req)continue;
   const id=++requestId,started=Date.now();
   let response:HttpResponse;
   try{response=handler(requestFromCom(req));}
   catch(e){response=json({error:String(e)},400);}
   diagnostics?.recordDeferred?.('http.request.'+id+'.handle',Date.now()-started);
   sendResponse(req,response,diagnostics,id,String(req.RawUrl));
  }
 }finally{server.Stop();}
}
