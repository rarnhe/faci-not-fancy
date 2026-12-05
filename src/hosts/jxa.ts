import {createCocoaFilePort} from '../adapters/cocoa-fs.ts';
import {createCocoaXmlPort} from '../adapters/cocoa-xml.ts';
import {serveCocoaHttp} from '../adapters/cocoa-http.ts';
import {unbase64,utf8Text} from '../shared/binary.ts';
import {runHost} from '../core/host.ts';
declare const ObjC:any;
declare const $:any;
declare const __FACI_BROWSER__:string;
declare const __FACI_HTML__:string;
declare const __FACI_PSD__:string;
declare const __FACI_OCTAVE__:string;
function unwrap(v:any):string{return typeof v==='string'?v:String(ObjC.unwrap(v));}
function context(){
 ObjC.import('Foundation');
 const manager=$.NSFileManager.defaultManager,info=$.NSProcessInfo.processInfo;
 const absolute=(p:string)=>unwrap($.NSString.stringWithString(p.charAt(0)==='/'?p:unwrap(manager.currentDirectoryPath)+'/'+p).stringByStandardizingPath);
 const args=ObjC.unwrap(info.arguments) as string[];
 let script='';
 for(let i=0;i<args.length;i++)if(/(?:^|\/)FACInotFancy_osascript\.js$/.test(unwrap(args[i]))){script=absolute(unwrap(args[i]));break;}
 if(!script)throw Error('Cannot locate FACInotFancy_osascript.js; invoke it as a script file');
 const dir=script.slice(0,script.lastIndexOf('/'))||'/';
 const env=ObjC.unwrap(info.environment),fs=createCocoaFilePort();
 return {fs,xml:createCocoaXmlPort(),resources:{script:utf8Text(unbase64(__FACI_BROWSER__)),embedded:{html:unbase64(__FACI_HTML__),psd:__FACI_PSD__?unbase64(__FACI_PSD__):null,octave:__FACI_OCTAVE__?unbase64(__FACI_OCTAVE__):null}},defaultAssets:dir,absolute,
  environment(name:string){const v=env[name];return v?unwrap(v):'';},
  serve:serveCocoaHttp,log(message:string){console.log(message);},
  open(url:string){const task=$.NSTask.alloc.init;task.launchPath='/usr/bin/open';task.arguments=[url];task.launch;}
 };
}
export function run(argv:string[]=[]):string{return runHost(argv,context());}
