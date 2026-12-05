import {build} from 'esbuild';
import ts from 'typescript';
import {readFile} from 'node:fs/promises';
import {mkdir,copyFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const ROOT=fileURLToPath(new URL('.',import.meta.url));
const DIST=join(ROOT,'dist');

export async function buildViewer(){
 await mkdir(DIST,{recursive:true});
 await build({absWorkingDir:ROOT,entryPoints:['src/viewer/cad_viewer.ts'],outfile:'dist/cad_viewer.js',bundle:true,format:'esm',platform:'browser',target:'es2022'});
 await copyFile(join(ROOT,'src/viewer/index.html'),join(DIST,'index.html'));
}

export async function buildNativeHosts(){
 // JXA exports run(argv) through an IIFE; classic cscript JScript is
 // older than ES5, so lower TS syntax first and avoid modern builtins.
 await build({absWorkingDir:ROOT,entryPoints:['src/hosts/jxa.ts'],outfile:'dist/faci.osascript.js',bundle:true,platform:'neutral',format:'iife',globalName:'FaciJxa',target:'es2020',footer:{js:'function run(argv) { return FaciJxa.run(argv); }'}});
 await build({absWorkingDir:ROOT,entryPoints:['src/hosts/wsh.ts'],outfile:'dist/faci.cscript.js',bundle:true,platform:'neutral',format:'iife',target:'es5',charset:'ascii',plugins:[{
  name:'legacy-jscript-typescript',
  setup(api){api.onLoad({filter:/\.ts$/},async(args)=>{
   const source=await readFile(args.path,'utf8');
   return {contents:ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES5,module:ts.ModuleKind.ESNext}}).outputText,loader:'js'};
  });}
 }]});
}
export async function buildRelease(){
 await buildViewer();
 await buildNativeHosts();
 // Bundle all runtime packages. CJS dependencies such as yauzl still use
 // Node's built-in require(); createRequire makes that available in ESM.
 await build({
  absWorkingDir:ROOT,entryPoints:['src/hosts/node-release.ts'],outfile:'dist/main.js',
  bundle:true,platform:'node',target:'node24',format:'esm',packages:'bundle',
  banner:{js:"import { createRequire as __faciCreateRequire } from 'node:module'; const require = __faciCreateRequire(import.meta.url);"},
 });
 // Establish ESM independently of the containing directory's package.json.
 await writeFile(join(DIST,'package.json'),JSON.stringify({type:'module',private:true},null,2)+'\n');
 // Runtime assets are independent user data. Never copy or overwrite a
 // workbook, SVG, CSV or scene JSON during a code build.
 await mkdir(join(DIST,'assets'),{recursive:true});
 await copyFile(join(ROOT,'src/assets/README.md'),join(DIST,'assets/README.md'));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
 await buildRelease();
