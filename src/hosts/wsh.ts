import {createActiveXFilePort} from '../adapters/activex-fs.ts';
import {createActiveXXmlPort} from '../adapters/activex-xml.ts';
import {prepareRegFreeHttp,cancelRegFreeHttpPreparation,serveRegFreeHttp} from '../adapters/activex-http.ts';
import {createLazyBrowserResources} from '../shared/lazy-resources.ts';
import {StartupDiagnostics} from '../shared/performance.ts';
import {runHost} from '../core/host.ts';
declare const WScript:any;
declare const ActiveXObject:any;
declare const Enumerator:any;
declare const __FACI_BROWSER__:string;
declare const __FACI_HTML__:string;
declare const __FACI_PSD__:string;
declare const __FACI_OCTAVE__:string;
declare const __FACI_PSD_JSON__:string;
declare const __FACI_OCTAVE_JSON__:string;
try{
 const fso=new ActiveXObject('Scripting.FileSystemObject'),shell=new ActiveXObject('WScript.Shell'),env=shell.Environment('PROCESS'),fs=createActiveXFilePort();
 const args:string[]=[];for(let i=0;i<WScript.Arguments.length;i++)args.push(String(WScript.Arguments.Item(i)));
 // Only the first positional argument is the manifest; the core still owns all flags.
 let manifest=args.length&&args[0].charAt(0)!=='-'?String(fso.GetAbsolutePathName(args.shift())):'';
 const consoleHost=/cscript\.exe$/i.test(String(WScript.FullName));
 const log=(s:string)=>{if(consoleHost)WScript.StdOut.WriteLine(s);};
 const diagnostics=new StartupDiagnostics(consoleHost?'cscript':'wscript',args.indexOf('--profile')>=0||String(env.Item('FACI_PROFILE')||'')==='1',log);
 const resources=createLazyBrowserResources({script:__FACI_BROWSER__,html:__FACI_HTML__,psd:__FACI_PSD__,octave:__FACI_OCTAVE__,psdJson:__FACI_PSD_JSON__,octaveJson:__FACI_OCTAVE_JSON__});
 const assets=String(fso.GetParentFolderName(WScript.ScriptFullName));
 // The published native RegFree COM manifest selects amd64. Check-only and
 // note-sync commands do not load the COM server and still work on x86 WSH.
 const requiresHttp=args.indexOf('--check')<0&&args.indexOf('--sync-notes')<0;
 // Double-click / no-argument launch: use the first .manifest beside this
 // script. An explicitly supplied manifest path always takes precedence.
 if(requiresHttp&&!manifest){
  const files=new Enumerator(fso.GetFolder(assets).Files);
  for(;!files.atEnd();files.moveNext()){
   const file=files.item();
   if(String(fso.GetExtensionName(file.Name)).toLowerCase()==='manifest'){
    manifest=String(file.Path);break;
   }
  }
  if(!manifest)throw Error('No .manifest file found beside FACInotFancy_cscript.js: '+assets);
 }
 if(requiresHttp&&String(env.Item('PROCESSOR_ARCHITECTURE')||'').toLowerCase()==='x86')
  throw Error('WshHttpServer.dll requires 64-bit Cscript/Wscript (System32), not SysWOW64');
 const output=runHost(args,{
  fs,xml:createActiveXXmlPort(),resources,defaultAssets:assets,
  absolute(p){return String(fso.GetAbsolutePathName(p));},
  environment(n){return String(env.Item(n)||'');},
  prepareHttp(port,diag){prepareRegFreeHttp(manifest,port,diag);},cancelHttpPreparation:cancelRegFreeHttpPreparation,
  serve(port,handle,ready,stop,diag){serveRegFreeHttp(manifest,port,handle,ready,stop,diag);},log,diagnostics,
  open(url){shell.Run('rundll32.exe url.dll,FileProtocolHandler '+url,1,false);}
 });
 if(consoleHost)log(output);else if(args.indexOf('--check')>=0||args.indexOf('--sync-notes')>=0)WScript.Echo(output);
}catch(e){const error=e as {message?:string;description?:string}|null;const message='FACI WSH: '+String(error&&(error.message||error.description)||e);try{WScript.StdErr.WriteLine(message);}catch(_){WScript.Echo(message);}WScript.Quit(1);}
