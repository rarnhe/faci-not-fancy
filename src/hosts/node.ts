import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createNodeFilePort} from '../adapters/node-fs.ts';
import {createNodeXmlPort} from '../adapters/node-xml.ts';
import {createNodeHttpServer,openNodeBrowser,serveNodeHttp} from '../adapters/node-http.ts';
import {createCoreApplication} from '../core/application.ts';
import {buildBrowserResources} from '../../build.ts';
import {runHost} from '../core/host.ts';
import {StartupDiagnostics} from '../shared/performance.ts';

const ROOT=fileURLToPath(new URL('../../',import.meta.url)),ASSETS=join(ROOT,'assets');
export async function createApplication(root=ASSETS){
 const resources=await buildBrowserResources(),app=createCoreApplication(root,createNodeFilePort(),createNodeXmlPort(),resources);
 return {state:app.state,server:createNodeHttpServer(app.handle)};
}
async function start(){
 const args=process.argv.slice(2),enabled=args.indexOf('--profile')>=0||process.env.FACI_PROFILE==='1';
 const diagnostics=new StartupDiagnostics('Node',enabled,console.log);
 const resources=await diagnostics.measureAsync('browser.bundle',buildBrowserResources),fs=createNodeFilePort();
 const out=runHost(args,{
  fs,xml:createNodeXmlPort(),resources,defaultAssets:ASSETS,absolute:resolve,
  environment(n){return process.env[n]||'';},
  log:console.log,open:openNodeBrowser,
  serve:serveNodeHttp,diagnostics
 });
 if(process.argv.includes('--check')||process.argv.includes('--sync-notes'))console.log(out);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
 start().catch(e=>{console.error(e);process.exitCode=1;});
