import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startApplication} from '../server/application.ts';

// Bundled entry: import.meta.url points to dist/main.js, not the source tree.
const ROOT=fileURLToPath(new URL('.',import.meta.url));
import {CadState} from '../server/cad_service.ts';
import {discoverNotes} from '../server/notes_service.ts';
import {mergeNotes,serializeNotes} from '../core/notes.ts';
import {writeFileSync} from 'node:fs';
async function run(){
 const args=process.argv.slice(2);
 let assets=process.env.FACI_ASSETS?resolve(process.env.FACI_ASSETS):join(ROOT,'assets');
 let output:string|null=null;
 for(let i=0;i<args.length;i++){
  const flag=args[i],value=args[++i];if(!value)throw Error('Missing value for '+flag);
  if(flag==='--assets')assets=resolve(value);
  else if(flag==='--discover-notes')output=resolve(value);
  else throw Error('Unknown flag: '+flag);
 }
 if(output){
  const state=new CadState(assets);await state.refresh(true);
  writeFileSync(output,serializeNotes(mergeNotes([],discoverNotes(state))),{encoding:'utf8',flag:'wx'});
 }else await startApplication(assets,ROOT);
}
run().catch(e=>{console.error(e);process.exitCode=1});
