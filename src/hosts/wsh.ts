import {createActiveXFilePort} from '../adapters/activex-fs.ts';
import {runNativeHost} from '../core/native-host.ts';
declare const WScript:any;
declare const ActiveXObject:any;
function quote(s:string):string{
 // WshShell.Run expands environment placeholders; reject them rather than
 // silently reinterpret paths. Arguments never pass through cmd.exe.
 if(/[%"\r\n]/.test(s))throw Error('Unsupported command argument: '+s);
 return '"'+s.replace(/\\+$/,m=>m+m)+'"';
}
try{
 const fso=new ActiveXObject('Scripting.FileSystemObject');
 const shell=new ActiveXObject('WScript.Shell'),env=shell.Environment('PROCESS');
 const args:string[]=[];for(let i=0;i<WScript.Arguments.length;i++)args.push(String(WScript.Arguments.Item(i)));
 const fs=createActiveXFilePort();
 const output=runNativeHost(args,{
  fs,releaseDir:String(fso.GetParentFolderName(WScript.ScriptFullName)),
  absolute(p){return String(fso.GetAbsolutePathName(p));},
  environment(n){return String(env.Item(n)||'');},
  temporaryPath(){return fs.join(String(fso.GetSpecialFolder(2).Path),String(fso.GetTempName()));},
  removeTemp(p){if(fso.FileExists(p))fso.DeleteFile(p,true);},
  invoke(executable,argv){
   const cmd=[quote(executable)];for(let i=0;i<argv.length;i++)cmd.push(quote(argv[i]));
   return Number(shell.Run(cmd.join(' '),1,true));
  }
 });
 WScript.Echo(output);
}catch(e){WScript.StdErr.WriteLine('FACI WSH: '+String(e));WScript.Quit(1);}
