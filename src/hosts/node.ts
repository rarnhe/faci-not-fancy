import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApplication as createServerApplication,startApplication} from '../server/application.ts';
import {buildRelease} from '../../build.ts';

const ROOT=fileURLToPath(new URL('../../',import.meta.url));
const ASSETS=join(ROOT,'src','assets');
const DIST=join(ROOT,'dist');
// Source entry is for development; exported factory also supports test fixtures.
export function createApplication(root=ASSETS,dist=DIST){
 return createServerApplication(root,dist);
}
async function start(){
 await buildRelease();
 await startApplication(process.env.FACI_ASSETS?resolve(process.env.FACI_ASSETS):ASSETS,DIST);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
 start().catch(e=>{console.error(e);process.exitCode=1});
