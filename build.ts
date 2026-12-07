import {build} from 'esbuild';
import ts from 'typescript';
import babel from '@babel/core';
import type {PluginObj} from '@babel/core';
import {parse} from 'acorn';
import {mkdir,readFile,writeFile,rm,chmod,copyFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {BrowserResources} from './src/ports/http-port.ts';
const ROOT=fileURLToPath(new URL('.',import.meta.url));
let browser:Promise<BrowserResources>|undefined;
export function buildBrowserResources(){
 return browser??=(async()=>{
  const output=await build({absWorkingDir:ROOT,entryPoints:['src/shared/browser/cad_viewer.ts'],write:false,bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'inline'});
  return {htmlPath:join(ROOT,'assets/index.html'),script:output.outputFiles[0].text};
 })();
}
/** Reference: Create.library-ms Babel IE6 target and reserved-word plugins.
 * esbuild links modules; Babel transforms the entire host bundle, including
 * generated helpers and the legacy compatibility layer, before payloads.
 */
export function lowerClassicJScript(source:string):{code:string;regexes:[string,string][]}{
 const regexes:[string,string][]=[];
 const legacyRegex=():PluginObj=>({visitor:{RegExpLiteral:{exit(path){
  const {pattern,flags}=path.node;
  if(/[^gim]/.test(flags)||/\(\?<|\\[pP]\{/.test(pattern))throw Error('Unsupported classic JScript regular expression: '+pattern);
  regexes.push([pattern,flags]);
  // Do not leave regex literals for the legacy lexer (e.g. slash inside
  // character classes). The constructor sees the original pattern bytes.
  path.replaceWith(babel.types.newExpression(babel.types.identifier('RegExp'),[babel.types.stringLiteral(pattern),babel.types.stringLiteral(flags)]));
 }}}});
 const result=babel.transformSync(source,{
  babelrc:false,configFile:false,sourceType:'script',comments:false,compact:false,
  presets:[['@babel/preset-env',{targets:{ie:'6'},modules:false,loose:true,useBuiltIns:false}]],
  plugins:[legacyRegex,'@babel/plugin-transform-property-literals','@babel/plugin-transform-member-expression-literals','@babel/plugin-transform-reserved-words'],
  generatorOpts:{jsescOption:{minimal:false}}
 });
 if(!result?.code)throw Error('Babel classic JScript output missing');
 // Convert any remaining non-ASCII characters (only literals after Babel
 // emits escaped identifiers/strings); no dependence on Windows ANSI CP.
 const code=result.code.replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
 return {code,regexes};
}
export function validateClassicJScript(code:string){
 if(/[^\x00-\x7f]/.test(code))throw Error('Classic JScript must be ASCII');
 const ast=parse(code,{ecmaVersion:3,sourceType:'script',allowReserved:false});
 const visit=(value:unknown)=>{
  if(!value||typeof value!=='object')return;
  if(Array.isArray(value)){value.forEach(visit);return;}
  const n=value as Record<string,unknown>;
  if(n.type==='Literal'&&n.regex)throw Error('Unconverted JScript regex literal');
  for(const key of Object.keys(n))visit(n[key]);
 };
 visit(ast);
}
function embedBase64(name:string,value:string|Uint8Array){
 const encoded=(typeof value==='string'?Buffer.from(value,'utf8'):Buffer.from(value)).toString('base64'),chunks:string[]=[];
 for(let i=0;i<encoded.length;i+=4096)chunks.push(JSON.stringify(encoded.slice(i,i+4096)));
 return 'var '+name+'=[\n'+chunks.join(',\n')+'\n].join("");\n';
}
/**
 * Compile the vendored, statically-linked x64 COM HTTP.sys DLL on Windows.
 * A successful local build can be reused by later release fixture builds.
 * Do not accept a stale DLL copied into dist from the upstream prototype:
 * FACI requires the extended SendBase64 / security-header interface.
 */
function nativeHttpBuildDir(){return join(ROOT,'native','wsh-http','build');}
function ensureNativeHttpBuilt(){
 if(process.platform!=='win32')return;
 const out=join(nativeHttpBuildDir(),'Release','WshHttpServer.dll');
 if(existsSync(out))return;
 const src=join(ROOT,'native','wsh-http'),dir=nativeHttpBuildDir();
 const run=(args:string[])=>{
  const r=spawnSync('cmake',args,{cwd:ROOT,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});
  if(r.error||r.status!==0)throw Error('RegFree COM native CMake build failed: '+String(r.error||'')+'\\n'+(r.stdout||'')+'\\n'+(r.stderr||''));
 };
 run(['-S',src,'-B',dir,'-A','x64']);
 run(['--build',dir,'--config','Release','--parallel']);
 if(!existsSync(out))throw Error('Native HTTP.sys COM build did not produce '+out);
}
async function publishNativeHttp(outDir:string){
 if(process.platform!=='win32')return;
 ensureNativeHttpBuilt();
 const compiled=join(nativeHttpBuildDir(),'Release');
 for(const name of ['WshHttpServer.dll','WshHttpServer.manifest'])
  await copyFile(join(compiled,name),join(outDir,name));
}

export async function buildRelease(options:{referenceAssets?:string;outputDir?:string}={}){
 const DIST=options.outputDir??join(ROOT,'dist'),referenceAssets=options.referenceAssets??join(ROOT,'assets');
 const resources=await buildBrowserResources();
 const html=await readFile(join(ROOT,'assets/index.html'));
 if(!html.length||html.length>2*1024*1024)throw Error('Invalid embedded index.html size');
 // Reference SVGs are optional engineering templates, not tracked fixtures.
 // An empty payload means unavailable: native hosts must never fall back to disk.
 const reference=async(name:string)=>{
  try{const data=await readFile(join(referenceAssets,name));if(!data.length||data.length>128*1024*1024)throw Error('Invalid reference SVG size: '+name);return data;}
  catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;console.warn('Embedded reference unavailable: '+name+' (missing at build time)');return Buffer.alloc(0);}
 };
 const psd=await reference('PSD_base.svg'),octave=await reference('1-3-Octave_base.svg');
 await mkdir(DIST,{recursive:true});
 await publishNativeHttp(DIST);
 const common={absWorkingDir:ROOT,bundle:true,platform:'neutral' as const,format:'iife' as const,mainFields:['module','main'],legalComments:'inline' as const};
 // Both native scripts share exactly the same original resource bytes.
 const payload=embedBase64('faciBrowserBase64',resources.script)+embedBase64('faciHtmlBase64',html)+embedBase64('faciPsdBase64',psd)+embedBase64('faciOctaveBase64',octave);
 const define={__FACI_BROWSER__:'faciBrowserBase64',__FACI_HTML__:'faciHtmlBase64',__FACI_PSD__:'faciPsdBase64',__FACI_OCTAVE__:'faciOctaveBase64'};
 const jxaPath=join(DIST,'FACInotFancy_osascript.js');
 await build({...common,entryPoints:['src/hosts/jxa.ts'],outfile:jxaPath,target:'es2020',globalName:'FaciJxa',define,
  banner:{js:payload},footer:{js:'function run(argv) { return FaciJxa.run(argv); }'}});
 if(process.platform!=='win32')await chmod(jxaPath,0o755);
 const legacy=await readFile(join(ROOT,'src/hosts/wsh-legacy.js'),'utf8');
 const linked=await build({...common,entryPoints:['src/hosts/wsh.ts'],write:false,target:'es5',charset:'ascii',
  define,plugins:[{name:'legacy-jscript',setup(api){
   api.onLoad({filter:/\.ts$/},async(args)=>({contents:ts.transpileModule(await readFile(args.path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES5,module:ts.ModuleKind.ESNext}}).outputText,loader:'js'}));
  }}]});
 const lowered=lowerClassicJScript(legacy+'\n'+linked.outputFiles[0].text);
 // Eagerly construct every host regular expression before entering the
 // application. --check consequently verifies even rarely used patterns.
 const patterns=JSON.stringify(lowered.regexes).replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
 const probe='(function(){var p='+patterns+';for(var i=0;i<p.length;i++)new RegExp(p[i][0],p[i][1]);})();\n';
 const cscript='/* Classic JScript / ASCII, ES3 checked */\n'+probe+payload+lowered.code+'\n';
 validateClassicJScript(cscript);
 await writeFile(join(DIST,'FACInotFancy_cscript.js'),cscript.replace(/\r?\n/g,'\r\n'),'ascii');
 // Clean only obsolete known build outputs, never user assets.
 for(const file of ['main.js','cad_viewer.js','index.html','package.json','faci.osascript.js','faci.cscript.js','FACInotFancy_wscript.js','FACInotFancy_wsh.js','FACInotFancy_automator.js'])await rm(join(DIST,file),{force:true});
 // No assets directory is generated. Never remove existing legacy assets or engineering data.
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildRelease();
