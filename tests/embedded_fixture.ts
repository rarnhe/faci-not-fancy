import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildRelease} from '../build.ts';
// Deliberately distinct, Unicode-containing, byte-preserving fixtures.
// These are test resources, never default engineering templates.
export const PSD_FIXTURE=Buffer.from('\uFEFF<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80">\r\n<text x="2" y="15">PSD 参考</text><path d="M0 80 L120 0" stroke="black"/>\r\n</svg>\r\n');
export const OCTAVE_FIXTURE=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><text x="2" y="15">倍频程</text><rect x="10" y="20" width="30" height="40" fill="blue"/></svg>\n');
export async function buildEmbeddedFixture(outputDir:string){
 const ref=mkdtempSync(join(tmpdir(),'faci-embedded-input-'));
 try{
  writeFileSync(join(ref,'PSD_base.svg'),PSD_FIXTURE);
  writeFileSync(join(ref,'1-3-Octave_base.svg'),OCTAVE_FIXTURE);
  await buildRelease({referenceAssets:ref,outputDir});
 }finally{rmSync(ref,{recursive:true,force:true});}
}
