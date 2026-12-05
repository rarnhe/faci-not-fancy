import {createCocoaFilePort} from '../adapters/cocoa-fs.ts';
import {createDomXmlPort} from '../adapters/dom-xml.ts';
import {serveCocoaHttp} from '../adapters/cocoa-http.ts';
import {runHost} from '../core/host.ts';
declare const ObjC:any;
declare const $:any;
declare const __FACI_HTML__:string;
declare const __FACI_BROWSER__:string;
function unwrap(v:any):string{return typeof v==='string'?v:String(ObjC.unwrap(v));}
function context(){
 ObjC.import('Foundation');
 const manager=$.NSFileManager.defaultManager,info=$.NSProcessInfo.processInfo;
 const absolute=(p:string)=>unwrap($.NSString.stringWithString(p.charAt(0)==='/'?p:unwrap(manager.currentDirectoryPath)+'/'+p).stringByStandardizingPath);
 const args=ObjC.unwrap(info.arguments) as string[];
 let script='';
 for(let i=0;i<args.length;i++)if(/(?:^|\/)FACInotFancy_(?:osascript|automator)\.js$/.test(unwrap(args[i]))){script=absolute(unwrap(args[i]));break;}
 const dir=script?script.slice(0,script.lastIndexOf('/')):unwrap(manager.currentDirectoryPath);
 const env=ObjC.unwrap(info.environment),fs=createCocoaFilePort();
 return {fs,xml:createDomXmlPort(),resources:{html:__FACI_HTML__,script:__FACI_BROWSER__},defaultAssets:fs.join(dir,'assets'),absolute,
  environment(name:string){const v=env[name];return v?unwrap(v):'';},
  serve:serveCocoaHttp,log(message:string){console.log(message);},
  open(url:string){const task=$.NSTask.alloc.init;task.launchPath='/usr/bin/open';task.arguments=[url];task.launch;}
 };
}
export function run(argv:string[]=[]):string{return runHost(argv,context());}
export function automator(input:any[]=[],parameters?:unknown):any{
 // A Finder Quick Action supplies one directory or XLSX. A direct
 // osascript invocation (used by CI) can supply ordinary CLI flags.
 if(parameters===undefined&&(!input.length||typeof input[0]==='string'&&input[0].indexOf('--')===0))return run(input);
 if(input.length!==1)throw Error('Select exactly one assets folder or XLSX');
 const host=context(),path=host.absolute(String(input[0]));
 const root=/\.xlsx$/i.test(path)?path.slice(0,path.lastIndexOf('/')):path;
 if(host.fs.stat(root)!=='directory')throw Error('Not an assets folder: '+root);
 runHost(['--assets',root],host);return input;
}
