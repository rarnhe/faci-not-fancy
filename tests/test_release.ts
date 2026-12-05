import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,writeFileSync,readFileSync,rmSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PSD_FIXTURE,OCTAVE_FIXTURE,buildEmbeddedFixture} from './embedded_fixture.ts';
import {fileURLToPath} from 'node:url';
import {buildRelease,validateClassicJScript,lowerClassicJScript} from '../build.ts';
const ROOT=fileURLToPath(new URL('../',import.meta.url)),DIST=join(ROOT,'dist');
export const OUTPUTS=['FACInotFancy_osascript.js','FACInotFancy_automator.js','FACInotFancy_wsh.js'];
test('only three self-contained JS files are built; rebuild preserves real assets',async()=>{
 const marker=mkdtempSync(join(DIST,'assets','preserve-')),source=mkdtempSync(join(ROOT,'assets','private-'));
 try{
  writeFileSync(join(marker,'scene.json'),'{"local":true}');writeFileSync(join(source,'secret.csv'),'private data');
  // Simulate the previous build layout. Only known obsolete files are removed.
  for(const name of ['main.js','cad_viewer.js','index.html','package.json','faci.osascript.js','faci.cscript.js','FACInotFancy_wscript.js','FACInotFancy_cscript.js'])writeFileSync(join(DIST,name),'obsolete');
  await buildRelease();
  assert.equal(readFileSync(join(marker,'scene.json'),'utf8'),'{"local":true}');
  assert.equal(existsSync(join(DIST,'assets',source.split(/[\\/]/).pop()!)),false);
  assert.deepEqual(readdirSync(DIST).sort(),['assets',...OUTPUTS].sort());
  assert.deepEqual(readFileSync(join(DIST,'assets','index.html')),readFileSync(join(ROOT,'assets','index.html')));
  assert.equal(existsSync(join(ROOT,'src','adapters','browser')),false);
  const classic=readFileSync(join(DIST,'FACInotFancy_wsh.js'),'ascii');validateClassicJScript(classic);
  assert.match(classic,/var faciBrowserBase64=/);
  for(const file of OUTPUTS){const path=join(DIST,file);assert.ok(statSync(path).size>100000,file);const code=readFileSync(path,'utf8');assert.ok(code.includes('/viewer/cad-layout.json'));assert.ok(code.includes('/viewer/cad_viewer.js'));assert.ok(!code.includes('--discover-notes'));}
 }finally{rmSync(marker,{recursive:true,force:true});rmSync(source,{recursive:true,force:true});}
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
test('WSH embeds exact HTML and both SVG byte streams, never copies measurement data',async()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-embedded-build-'));
 try{
  await buildEmbeddedFixture(join(root,'output'));
  const code=readFileSync(join(root,'output','FACInotFancy_wsh.js'),'ascii');
  validateClassicJScript(code);
  assert.deepEqual(payload(code,'faciHtmlBase64'),readFileSync(join(ROOT,'assets','index.html')));
  assert.deepEqual(payload(code,'faciPsdBase64'),PSD_FIXTURE);
  assert.deepEqual(payload(code,'faciOctaveBase64'),OCTAVE_FIXTURE);
  assert.deepEqual(readdirSync(join(root,'output','assets')).sort(),['README.md','index.html']);
  await buildRelease({referenceAssets:root,outputDir:join(root,'missing')});
  const empty=readFileSync(join(root,'missing','FACInotFancy_wsh.js'),'ascii');
  assert.equal(payload(empty,'faciPsdBase64').length,0);
  assert.equal(payload(empty,'faciOctaveBase64').length,0);
 }finally{rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
