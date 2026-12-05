import {build} from 'esbuild';
import ts from 'typescript';
import {mkdir,copyFile,readFile,writeFile,rm,chmod} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {BrowserResources} from './src/ports/http-port.ts';
const ROOT=fileURLToPath(new URL('.',import.meta.url)),DIST=join(ROOT,'dist');
let browser:Promise<BrowserResources>|undefined;
export function buildBrowserResources(){
 return browser??=(async()=>{
  const output=await build({absWorkingDir:ROOT,entryPoints:['src/adapters/browser/cad_viewer.ts'],write:false,bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'inline'});
  return {html:await readFile(join(ROOT,'src/adapters/browser/index.html'),'utf8'),script:output.outputFiles[0].text};
 })();
}
export async function buildRelease(){
 const resources=await buildBrowserResources();
 await mkdir(DIST,{recursive:true});
 const define={__FACI_HTML__:JSON.stringify(resources.html),__FACI_BROWSER__:JSON.stringify(resources.script)};
 const common={absWorkingDir:ROOT,bundle:true,platform:'neutral' as const,format:'iife' as const,mainFields:['module','main'],define,legalComments:'inline' as const};
 // Both macOS files embed identical core and browser bytes, not a sibling script.
 for(const mode of ['osascript','automator']){
  const path=join(DIST,'FACInotFancy_'+mode+'.js');
  await build({...common,entryPoints:['src/hosts/jxa.ts'],outfile:path,target:'es2020',globalName:'FaciJxa',
   footer:{js:mode==='osascript'?'function run(argv) { return FaciJxa.run(argv); }':'function run(input, parameters) { return FaciJxa.automator(input, parameters); }'}});
  if(process.platform!=='win32')await chmod(path,0o755);
 }
 const legacy=await readFile(join(ROOT,'src/adapters/wsh-legacy.js'),'utf8');
 // Keep legacy JScript source lines/literals small and ASCII-only.
 const embed=(name:string,value:string)=>{const chunks:string[]=[];for(let i=0;i<value.length;i+=4096)chunks.push(JSON.stringify(value.slice(i,i+4096)).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')));return 'var '+name+'=[\n'+chunks.join(',\n')+'\n].join(\"\");\n';};
 const wshResources=embed('faciHtmlResource',resources.html)+embed('faciBrowserResource',resources.script);
 await build({...common,entryPoints:['src/hosts/wsh.ts'],outfile:join(DIST,'FACInotFancy_wscript.js'),target:'es5',charset:'ascii',
  define:{__FACI_HTML__:'faciHtmlResource',__FACI_BROWSER__:'faciBrowserResource'},banner:{js:legacy+'\n'+wshResources},plugins:[{name:'legacy-jscript',setup(api){
   api.onLoad({filter:/\.ts$/},async(args)=>({contents:ts.transpileModule(await readFile(args.path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES5,module:ts.ModuleKind.ESNext}}).outputText,loader:'js'}));
  }}]});
 // Clean only obsolete known build outputs, never user assets.
 for(const file of ['main.js','cad_viewer.js','index.html','package.json','faci.osascript.js','faci.cscript.js'])await rm(join(DIST,file),{force:true});
 await mkdir(join(DIST,'assets'),{recursive:true});
 await copyFile(join(ROOT,'src/assets/README.md'),join(DIST,'assets/README.md'));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildRelease();
