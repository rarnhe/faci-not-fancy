import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {join,extname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {CadState} from './src/server/cad_service.ts';
import {catalog,validName,csvFilesForKey} from './src/server/cad_svg_catalog.ts';
import {sceneResponse,Conflict} from './src/server/scene_store.ts';
import {buildViewer} from './build.ts';
const ROOT=fileURLToPath(new URL('.',import.meta.url));
const json=(res:ServerResponse,value:unknown,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
const data=(res:ServerResponse,value:Buffer,type:string)=>{res.writeHead(200,{'Content-Type':type});res.end(value);};
function asset(root:string,parts:string[]){if(parts.length<1||parts.length>2||!parts.every(validName))throw Error('invalid asset path');const filename=parts.at(-1)!;if(!/\.(svg|csv)$/i.test(filename))throw Error('private asset');let p=realpathSync(root);for(const segment of parts){p=join(p,segment);if(lstatSync(p).isSymbolicLink())throw Error('symlink forbidden')}if(!lstatSync(p).isFile()||lstatSync(p).size>128*1024*1024)throw Error('invalid asset');return p;}
async function body(req:IncomingMessage){const chunks:Buffer[]=[];let n=0;for await(const c of req){const b=Buffer.from(c);n+=b.length;if(n>2*1024*1024)throw Error('request exceeds 2 MiB');chunks.push(b)}return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;}
export async function createApplication(root=join(ROOT,'assets'),dist=join(ROOT,'dist')){
 const state=new CadState(root);await state.refresh(true);
 const server=createServer(async(req,res)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 try{
 if(!req.headers.host||!/^((127\.0\.0\.1|localhost)(:\d+)?|\[::1\](:\d+)?)$/i.test(req.headers.host)){json(res,{error:'invalid host'},403);return}
 const u=new URL(req.url??'/','http://localhost'),p=u.pathname,method=req.method;
 if(method!=='GET'&&!(method==='POST'&&p==='/viewer/scenes.json')){json(res,{error:'method not allowed'},405);return}
 if(p==='/'){res.writeHead(302,{Location:'/viewer/index.html'});res.end();return}
 if(p==='/viewer/index.html'||p==='/viewer/cad_viewer.js'){const html=p.endsWith('.html');data(res,readFileSync(join(dist,html?'index.html':'cad_viewer.js')),html?'text/html; charset=utf-8':'text/javascript; charset=utf-8');return}
 if(p==='/viewer/cad-layout.json'||p==='/viewer/workbook-status.json'){await state.refresh();json(res,p.endsWith('cad-layout.json')?state.getManifest():{content_revision:state.revision,reload_warning:state.warning});return}
 const img=p.match(/^\/viewer\/cad-image\/(\d+)\/(\d+)$/);if(img){const v=state.image(Number(img[1]),Number(img[2]));data(res,v.bytes,v.type);return}
 const cat=p.match(/^\/viewer\/cad-svg-catalog\/(\d+)\/(\d+)$/);if(cat){await state.refresh();const gen=req.headers['x-cad-generation'];if(gen!==undefined&&gen!==String(state.generation)){json(res,{error:'workbook updated'},409);return}json(res,catalog(root,state.sheets,Number(cat[1]),Number(cat[2])));return}
 if(p==='/viewer/csv-files'){await state.refresh();json(res,{files:csvFilesForKey(root,state.sheets,u.searchParams.get('key')??'')});return}
 if(p==='/viewer/scenes.json'){if(method==='POST'){if(!req.headers['content-type']?.startsWith('application/json')){json(res,{error:'JSON required'},415);return}const origin=req.headers.origin;if(origin&&origin!=='http://'+req.headers.host){json(res,{error:'cross origin'},403);return}const v=await body(req);await state.refresh();json(res,sceneResponse(state,v));}else{await state.refresh();json(res,sceneResponse(state));}return}
 if(p.startsWith('/viewer/assets/')){const f=asset(root,p.slice('/viewer/assets/'.length).split('/').map(decodeURIComponent));const svg=extname(f).toLowerCase()==='.svg';if(svg)res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");data(res,readFileSync(f),svg?'image/svg+xml':'text/csv; charset=utf-8');return}
 json(res,{error:'not found'},404);
 }catch(e){if(!res.headersSent)json(res,{error:String(e)},e instanceof Conflict?409:req.method==='POST'?400:404);else res.end()}
 });return {server,state};
}
async function start(){await buildViewer();const {server,state}=await createApplication(process.env.FACI_ASSETS?resolve(process.env.FACI_ASSETS):undefined);for(const sheet of state.sheets)for(const o of sheet.objects)console.log(sheet.sheet,o.name,o.text??'',JSON.stringify(o.bounds_emu),'Y来源',JSON.stringify(o.vertical_geometry));
 const port=Number(process.env.PORT??8888);server.listen(port,'127.0.0.1',()=>{const addr=server.address();if(!addr||typeof addr==='string')return;const url='http://127.0.0.1:'+addr.port+'/viewer/index.html?rev='+state.revision;console.log(url);if(process.env.FACI_NO_BROWSER==='1')return;const cmd=process.platform==='win32'?'rundll32':process.platform==='darwin'?'open':'xdg-open';const args=process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url];const child=spawn(cmd,args,{stdio:'ignore',detached:true});child.on('error',e=>console.warn('Open browser:',e.message));child.unref();});}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))start().catch(e=>{console.error(e);process.exitCode=1});
