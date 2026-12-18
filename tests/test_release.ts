import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,existsSync,writeFileSync,readFileSync,rmSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PSD_FIXTURE,OCTAVE_FIXTURE,buildEmbeddedFixture} from './embedded_fixture.ts';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {buildRelease,validateClassicJScript,lowerClassicJScript} from '../build.ts';
import {WSH_HTTP_CSHARP_SOURCE,buildWshHttpIlSource,buildWshHttpManifest} from '../src/adapters/activex-http-source.ts';
const ROOT=fileURLToPath(new URL('../',import.meta.url)),DIST=join(ROOT,'dist');
export const OUTPUTS=['FACInotFancy_osascript.js','FACInotFancy_cscript.js'];
test('only two JS scripts are built; src/native is removed and optional external files/user assets are preserved',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-release-')),out=join(root,'dist'),legacyAssets=join(out,'assets');
 mkdirSync(legacyAssets,{recursive:true});
 const marker=mkdtempSync(join(legacyAssets,'preserve-')),source=mkdtempSync(join(ROOT,'assets','private-'));
 try{
  writeFileSync(join(marker,'scene.json'),'{"local":true}');writeFileSync(join(source,'secret.csv'),'private data');
  // Simulate the previous build layout. Only known obsolete files are removed.
  for(const name of ['main.js','cad_viewer.js','index.html','package.json','faci.osascript.js','faci.cscript.js','FACInotFancy_wscript.js','FACInotFancy_wsh.js','FACInotFancy_automator.js'])writeFileSync(join(out,name),'obsolete');
  // Optional external override files may coexist in dist/ if supplied manually.
  for(const name of ['WshHttpServer.dll','WshHttpServer.manifest'])writeFileSync(join(out,name),'keep while in use');
  writeFileSync(join(out,'drawing.csv'),'local note');
  await buildRelease({outputDir:out});
  assert.equal(readFileSync(join(out,'drawing.csv'),'utf8'),'local note');
  assert.equal(readFileSync(join(marker,'scene.json'),'utf8'),'{"local":true}');
  assert.equal(existsSync(join(out,'assets',source.split(/[\\/]/).pop()!)),false);
  assert.deepEqual(readdirSync(out).sort(),['assets','drawing.csv','WshHttpServer.dll','WshHttpServer.manifest',...OUTPUTS].sort());
  assert.equal(readFileSync(join(out,'WshHttpServer.dll'),'utf8'),'keep while in use');
  assert.equal(readFileSync(join(out,'WshHttpServer.manifest'),'utf8'),'keep while in use');
  assert.deepEqual(readdirSync(legacyAssets),[marker.split(/[\\/]/).pop()]);
  assert.equal(existsSync(join(ROOT,'src','adapters','browser')),false);
  assert.equal(existsSync(join(ROOT,'src','native')),false,'src/native/ must be completely removed');
  assert.equal(/[^\x00-\x7f]/.test(WSH_HTTP_CSHARP_SOURCE),false,'embedded C# source must be pure ASCII');
  for(const arch of ['amd64','x86'] as const){
   const il=buildWshHttpIlSource(arch),manifest=buildWshHttpManifest(arch);
   assert.equal(/[^\x00-\x7f]/.test(il),false,'IL shim must be pure ASCII: '+arch);
   assert.ok(il.endsWith('\n'),'IL source must end with trailing newline for ilasm.exe');
   assert.equal(/[^\x00-\x7f]/.test(manifest),false,'manifest template must be pure ASCII: '+arch);
  }
  const classic=readFileSync(join(out,'FACInotFancy_cscript.js'),'ascii');validateClassicJScript(classic);
  assert.match(classic,/var faciBrowserBase64=/);
  assert.doesNotMatch(classic,/faciHttpDllBase64|faciHttpManifestBase64|FACInotFancy-http|http\.com\.extract/);
  assert.match(classic,/Microsoft\.Windows\.ActCtx/);
  assert.match(classic,/WshHttpServer\.Server/);
  assert.match(classic,/TcpListener/);
  assert.match(classic,/csc\.exe/);
  assert.match(classic,/ilasm\.exe/);
  assert.doesNotMatch(readFileSync(join(out,'FACInotFancy_osascript.js'),'ascii'),/faciHttpDllBase64|faciHttpManifestBase64|TcpListener|csc\.exe|WshHttpServer/);
  assert.ok(!readFileSync(join(ROOT,'build.ts'),'utf8').includes('spawnSync'),'TS build must not compile native sources');

  assert.match(classic,/SendBase64/);
  assert.match(classic,/SendText/);
  assert.doesNotMatch(classic,/resource\.browser_js\.decode/);
  for(const file of OUTPUTS){const path=join(out,file);assert.ok(statSync(path).size>100000,file);const code=readFileSync(path,'utf8');assert.ok(code.includes('/viewer/cad-layout.json'));assert.ok(code.includes('/viewer/cad_viewer.js'));assert.ok(!code.includes('--discover-notes'));}
 }finally{rmSync(root,{recursive:true,force:true});rmSync(source,{recursive:true,force:true});}
});

test('classic compiler lowers reserved words and regex literals, rejecting modern regex syntax',()=>{
 const source='var o={default:1}; var result=o.default; var re=/[\\/](foo)(?:bar)/gi;';
 const {code,regexes}=lowerClassicJScript(source);
 validateClassicJScript(code);
 assert.equal(regexes.length,1);assert.match(code,/new RegExp/);
 assert.throws(()=>validateClassicJScript('var f = () => 1;'));
 assert.throws(()=>validateClassicJScript('var r = /x/;'));
 assert.throws(()=>lowerClassicJScript('var r = /(?<=x)y/;'));
});

function payload(code:string,name:string){
 const re=new RegExp('var '+name+'=\\[([\\s\\S]*?)\\]\\.join\\(""\\);'),match=re.exec(code);
 assert.ok(match,'missing embedded payload '+name);
 return Buffer.from(JSON.parse('['+match[1]+']').join(''),'base64');
}
test('Both native scripts embed exact HTML and both SVG byte streams, never copies measurement data',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-embedded-build-'));
 try{
  await buildEmbeddedFixture(join(root,'output'));
  for(const file of OUTPUTS){
   const code=readFileSync(join(root,'output',file),'utf8');
   if(file.includes('cscript'))validateClassicJScript(code);
   assert.deepEqual(payload(code,'faciHtmlBase64'),readFileSync(join(ROOT,'assets','index.html')));
   assert.deepEqual(payload(code,'faciPsdBase64'),PSD_FIXTURE);
   assert.deepEqual(payload(code,'faciOctaveBase64'),OCTAVE_FIXTURE);
  }
  assert.deepEqual(readdirSync(join(root,'output')).sort(),[...OUTPUTS].sort());
  await buildRelease({referenceAssets:root,outputDir:join(root,'missing')});
  for(const file of OUTPUTS){
   const empty=readFileSync(join(root,'missing',file),'utf8');
   assert.equal(payload(empty,'faciPsdBase64').length,0);
   assert.equal(payload(empty,'faciOctaveBase64').length,0);
  }
 }finally{rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});

test('JXA host links Foundation XML rather than bundling xmldom; measure isolated size change',async()=>{
 const entry=readFileSync(join(ROOT,'src','hosts','jxa.ts'),'utf8');
 const old=entry.replace("createCocoaXmlPort} from '../adapters/cocoa-xml.ts'","createNodeXmlPort} from '../adapters/node-xml.ts'").replace('xml:createCocoaXmlPort()','xml:createNodeXmlPort()');
 assert.notEqual(old,entry);
 const bundle=async(contents:string)=>build({
  absWorkingDir:ROOT,stdin:{contents,resolveDir:join(ROOT,'src','hosts'),sourcefile:'jxa.ts',loader:'ts'},
  bundle:true,platform:'neutral',format:'iife',mainFields:['module','main'],legalComments:'inline',target:'es2020',globalName:'FaciJxa',write:false,metafile:true,
  define:{__FACI_BROWSER__:'faciBrowserBase64',__FACI_HTML__:'faciHtmlBase64',__FACI_PSD__:'faciPsdBase64',__FACI_OCTAVE__:'faciOctaveBase64'}
 });
 const before=await bundle(old),after=await bundle(entry);
 assert.ok(Object.keys(before.metafile.inputs).some(p=>p.includes('@xmldom/xmldom')));
 assert.ok(!Object.keys(after.metafile.inputs).some(p=>p.includes('@xmldom/xmldom')));
 const a=before.outputFiles[0].contents.length,b=after.outputFiles[0].contents.length;
 assert.ok(b<a,'native XML adapter must reduce host bundle size');
 const release=readFileSync(join(DIST,'FACInotFancy_osascript.js'),'utf8');
 assert.match(release,/NSXMLDocument\.alloc\.initWithXMLStringOptionsError/);
 assert.doesNotMatch(release,/node_modules\/@xmldom\/xmldom\//);
 console.log('JXA host-only bytes (same build settings, excluding identical Base64): xmldom='+a+', NSXMLDocument='+b+', saved='+(a-b));
});
