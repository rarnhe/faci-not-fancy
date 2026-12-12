import {createCocoaFilePort} from '../adapters/cocoa-fs.ts';
import {createCocoaXmlPort} from '../adapters/cocoa-xml.ts';
import {serveCocoaHttp} from '../adapters/cocoa-http.ts';
import {createLazyBrowserResources} from '../shared/lazy-resources.ts';
import {StartupDiagnostics} from '../shared/performance.ts';
import {runHost} from '../core/host.ts';
declare const ObjC:any;
declare const $:any;
declare const __FACI_BROWSER__:string;
declare const __FACI_HTML__:string;
declare const __FACI_PSD__:string;
declare const __FACI_OCTAVE__:string;
declare const __FACI_PSD_JSON__:string;
declare const __FACI_OCTAVE_JSON__:string;
function unwrap(v:any):string{return typeof v==='string'?v:String(ObjC.unwrap(v));}
function context(diagnostics:StartupDiagnostics){
 ObjC.import('Foundation');
 const manager=$.NSFileManager.defaultManager,info=$.NSProcessInfo.processInfo;
 const absolute=(p:string)=>unwrap($.NSString.stringWithString(p.charAt(0)==='/'?p:unwrap(manager.currentDirectoryPath)+'/'+p).stringByStandardizingPath);
 const args=ObjC.unwrap(info.arguments) as string[];
 let script='';
 for(let i=0;i<args.length;i++)if(/(?:^|\/)FACInotFancy_osascript\.js$/.test(unwrap(args[i]))){script=absolute(unwrap(args[i]));break;}
 if(!script)throw Error('Cannot locate FACInotFancy_osascript.js; invoke it as a script file');
 const dir=script.slice(0,script.lastIndexOf('/'))||'/';
 const env=ObjC.unwrap(info.environment),fs=createCocoaFilePort();
 const resources=createLazyBrowserResources({script:__FACI_BROWSER__,html:__FACI_HTML__,psd:__FACI_PSD__,octave:__FACI_OCTAVE__,psdJson:__FACI_PSD_JSON__,octaveJson:__FACI_OCTAVE_JSON__});
 return {fs,xml:createCocoaXmlPort(),resources,defaultAssets:dir,absolute,
  environment(name:string){const v=env[name];return v?unwrap(v):'';},
  serve:serveCocoaHttp,diagnostics,log(message:string){console.log(message);},
  open(url:string){const task=$.NSTask.alloc.init;task.launchPath='/usr/bin/open';task.arguments=[url];task.launch;}
 };
}
export function run(argv:string[]=[]):string{
 const diagnostics=new StartupDiagnostics('JXA',argv.indexOf('--profile')>=0,message=>console.log(message));
 return runHost(argv,context(diagnostics));
}
