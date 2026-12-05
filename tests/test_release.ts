import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,writeFileSync,readFileSync,rmSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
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
