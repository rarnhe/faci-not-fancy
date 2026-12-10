import {LIFECYCLE_CHECK_MS} from '../core/lifecycle.ts';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {spawn} from 'node:child_process';
import type {HttpHandler} from '../ports/http-port.ts';
import {json} from '../core/application.ts';
import type {Payload} from '../ports/http-port.ts';
import {materializeBytes} from '../shared/binary.ts';
import type {StartupDiagnostics} from '../shared/performance.ts';
function payloadBuffer(p:Payload){return p.kind==='base64'?Buffer.from(p.data,'base64'):p.kind==='text'?Buffer.from(p.data,'utf8'):Buffer.from(materializeBytes(p.data));}
export function createNodeHttpServer(handle:HttpHandler,diagnostics?:StartupDiagnostics){
 return createServer(async(req,res)=>{
  try{
   const chunks:Buffer[]=[];let size=0;
   for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>2*1024*1024)throw Error('body too large');chunks.push(b);}
   const headers:Record<string,string>={};for(const [k,v] of Object.entries(req.headers))if(typeof v==='string')headers[k]=v;
   const out=handle({method:req.method||'',url:req.url||'/',headers,body:Buffer.concat(chunks)});
   const started=Date.now();
   const body=diagnostics?.isProfiling()?diagnostics.measureDeferred('http.response.payload.prepare',()=>payloadBuffer(out.body)):payloadBuffer(out.body);
   res.writeHead(out.status,out.headers);res.end(body);
   diagnostics?.recordDeferred('http.response.enqueue.'+out.body.kind,Date.now()-started);
  }catch(e){const out=json({error:String(e)},400);if(!res.headersSent)res.writeHead(out.status,out.headers);res.end(payloadBuffer(out.body));}
 });
}
export function openNodeBrowser(url:string){
 const cmd=process.platform==='win32'?'rundll32':process.platform==='darwin'?'open':'xdg-open';
 const args=process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url];
 const child=spawn(cmd,args,{stdio:'ignore',detached:true});child.on('error',e=>console.warn('Open browser:',e.message));child.unref();
}

export function serveNodeHttp(port:number,handler:HttpHandler,ready:(port:number)=>void,shouldStop:()=>boolean,diagnostics?:StartupDiagnostics){
 const server=createNodeHttpServer(handler,diagnostics);
 let timer:ReturnType<typeof setInterval>|undefined;
 const clear=()=>{if(timer!==undefined){clearInterval(timer);timer=undefined;}};
 server.on('error',e=>{clear();console.error(e);process.exitCode=1;});
 server.on('close',clear);
 server.listen(port,'127.0.0.1',()=>{
  const a=server.address();if(!a||typeof a==='string')return;
  ready(a.port);
  timer=setInterval(()=>{
   if(!shouldStop())return;
   clear();server.close();server.closeIdleConnections();
  },LIFECYCLE_CHECK_MS);
 });
}
