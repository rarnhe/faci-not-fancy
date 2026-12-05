import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createNodeFilePort} from '../adapters/node-fs.ts';
import {createDomXmlPort} from '../adapters/dom-xml.ts';
import {createNodeHttpServer,openNodeBrowser} from '../adapters/node-http.ts';
import {createCoreApplication} from '../core/application.ts';
import {buildBrowserResources} from '../../build.ts';
import {runHost} from '../core/host.ts';

const ROOT=fileURLToPath(new URL('../../',import.meta.url)),ASSETS=join(ROOT,'src','assets');
export async function createApplication(root=ASSETS){
 const resources=await buildBrowserResources(),app=createCoreApplication(root,createNodeFilePort(),createDomXmlPort(),resources);
 return {state:app.state,server:createNodeHttpServer(app.handle)};
}
async function start(){
 const resources=await buildBrowserResources(),fs=createNodeFilePort();
 const out=runHost(process.argv.slice(2),{
  fs,xml:createDomXmlPort(),resources,defaultAssets:ASSETS,absolute:resolve,
  environment(n){return process.env[n]||'';},
  log:console.log,open:openNodeBrowser,
  serve(port,handle,ready){const server=createNodeHttpServer(handle);server.on('error',e=>{console.error(e);process.exitCode=1;});server.listen(port,'127.0.0.1',()=>{const a=server.address();if(a&&typeof a!=='string')ready(a.port);});}
 });
 if(process.argv.includes('--check')||process.argv.includes('--sync-notes'))console.log(out);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
 start().catch(e=>{console.error(e);process.exitCode=1;});
