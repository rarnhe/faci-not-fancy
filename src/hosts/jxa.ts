import {createCocoaFilePort} from '../adapters/cocoa-fs.ts';
import {runNativeHost} from '../core/native-host.ts';
declare const ObjC:any;
declare const $:any;
export function run(argv:string[]=[]):string{
 ObjC.import('Foundation');
 const manager=$.NSFileManager.defaultManager,info=$.NSProcessInfo.processInfo;
 const unwrap=(v:any):string=>typeof v==='string'?v:String(ObjC.unwrap(v));
 const absolute=(p:string)=>{
  const path=p.charAt(0)==='/'?p:unwrap(manager.currentDirectoryPath)+'/'+p;
  return unwrap($.NSString.stringWithString(path).stringByStandardizingPath);
 };
 const args=ObjC.unwrap(info.arguments) as string[];
 let script='';
 for(let i=0;i<args.length;i++)if(/(?:^|\/)faci\.osascript\.js$/.test(unwrap(args[i]))){script=absolute(unwrap(args[i]));break;}
 if(!script)throw Error('Cannot locate faci.osascript.js');
 const releaseDir=script.slice(0,script.lastIndexOf('/'));
 const env=ObjC.unwrap(info.environment);
 return runNativeHost(argv,{
  fs:createCocoaFilePort(),releaseDir,absolute,
  environment(name){const v=env[name];return v?unwrap(v):'';},
  temporaryPath(){return unwrap($.NSTemporaryDirectory())+'/faci-'+unwrap($.NSUUID.UUID.UUIDString)+'.csv';},
  removeTemp(path){if(manager.fileExistsAtPath(path))manager.removeItemAtPathError(path,null);},
  invoke(executable,argv){
   const task=$.NSTask.alloc.init;
   task.launchPath='/usr/bin/env';task.arguments=[executable].concat(argv);
   task.launch;task.waitUntilExit;return Number(task.terminationStatus);
  }
 });
}
