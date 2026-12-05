import {createActiveXFilePort} from '../adapters/activex-fs.ts';
import {createActiveXXmlPort} from '../adapters/activex-xml.ts';
import {serveActiveXHttp} from '../adapters/activex-http.ts';
import {unbase64,utf8Text} from '../shared/binary.ts';
import {runHost} from '../core/host.ts';
declare const WScript:any;
declare const ActiveXObject:any;
declare const __FACI_BROWSER__:string;
try{
 const fso=new ActiveXObject('Scripting.FileSystemObject'),shell=new ActiveXObject('WScript.Shell'),env=shell.Environment('PROCESS'),fs=createActiveXFilePort();
 const args:string[]=[];for(let i=0;i<WScript.Arguments.length;i++)args.push(String(WScript.Arguments.Item(i)));
 const consoleHost=/cscript\.exe$/i.test(String(WScript.FullName));
 const log=(s:string)=>{if(consoleHost)WScript.StdOut.WriteLine(s);};
 const assets=fs.join(String(fso.GetParentFolderName(WScript.ScriptFullName)),'assets');
 const output=runHost(args,{
  fs,xml:createActiveXXmlPort(),resources:{htmlPath:fs.join(assets,'index.html'),script:utf8Text(unbase64(__FACI_BROWSER__))},defaultAssets:assets,
  absolute(p){return String(fso.GetAbsolutePathName(p));},
  environment(n){return String(env.Item(n)||'');},
  serve:serveActiveXHttp,log,
  open(url){shell.Run('rundll32.exe url.dll,FileProtocolHandler '+url,1,false);}
 });
 if(consoleHost)log(output);else if(args.indexOf('--check')>=0||args.indexOf('--sync-notes')>=0)WScript.Echo(output);
}catch(e){const message='FACI WSH: '+String(e);try{WScript.StdErr.WriteLine(message);}catch(_){WScript.Echo(message);}WScript.Quit(1);}
