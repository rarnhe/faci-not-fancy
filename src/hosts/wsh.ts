import {createActiveXFilePort} from '../adapters/activex-fs.ts';
import {createActiveXXmlPort} from '../adapters/activex-xml.ts';
import {prepareActiveXHttp,cancelActiveXHttpPreparation,serveActiveXHttp} from '../adapters/activex-http.ts';
import {unbase64,utf8Text} from '../shared/binary.ts';
import {createLazyBrowserResources} from '../shared/lazy-resources.ts';
import {StartupDiagnostics} from '../shared/performance.ts';
import {runHost} from '../core/host.ts';
declare const WScript:any;
declare const ActiveXObject:any;
declare const __FACI_BROWSER__:string;
declare const __FACI_HTML__:string;
declare const __FACI_PSD__:string;
declare const __FACI_OCTAVE__:string;
try{
 const fso=new ActiveXObject('Scripting.FileSystemObject'),shell=new ActiveXObject('WScript.Shell'),env=shell.Environment('PROCESS'),fs=createActiveXFilePort();
 const args:string[]=[];for(let i=0;i<WScript.Arguments.length;i++)args.push(String(WScript.Arguments.Item(i)));
 const consoleHost=/cscript\.exe$/i.test(String(WScript.FullName));
 const log=(s:string)=>{if(consoleHost)WScript.StdOut.WriteLine(s);};
 const diagnostics=new StartupDiagnostics(consoleHost?'cscript':'wscript',args.indexOf('--profile')>=0||String(env.Item('FACI_PROFILE')||'')==='1',log);
 const resources=createLazyBrowserResources({script:__FACI_BROWSER__,html:__FACI_HTML__,psd:__FACI_PSD__,octave:__FACI_OCTAVE__},unbase64,utf8Text,(name,work)=>diagnostics.measureDeferred(name,work));
 const assets=String(fso.GetParentFolderName(WScript.ScriptFullName));
 const output=runHost(args,{
  fs,xml:createActiveXXmlPort(),resources,defaultAssets:assets,
  absolute(p){return String(fso.GetAbsolutePathName(p));},
  environment(n){return String(env.Item(n)||'');},
  prepareHttp:prepareActiveXHttp,cancelHttpPreparation:cancelActiveXHttpPreparation,serve:serveActiveXHttp,log,diagnostics,
  open(url){shell.Run('rundll32.exe url.dll,FileProtocolHandler '+url,1,false);}
 });
 if(consoleHost)log(output);else if(args.indexOf('--check')>=0||args.indexOf('--sync-notes')>=0)WScript.Echo(output);
}catch(e){const message='FACI WSH: '+String(e);try{WScript.StdErr.WriteLine(message);}catch(_){WScript.Echo(message);}WScript.Quit(1);}
