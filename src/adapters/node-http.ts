import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {spawn} from 'node:child_process';
import type {HttpHandler} from '../ports/http-port.ts';
import {json} from '../core/application.ts';
export function createNodeHttpServer(handle:HttpHandler){
 return createServer(async(req,res)=>{
  try{
   const chunks:Buffer[]=[];let size=0;
   for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>2*1024*1024)throw Error('body too large');chunks.push(b);}
   const headers:Record<string,string>={};for(const [k,v] of Object.entries(req.headers))if(typeof v==='string')headers[k]=v;
   const out=handle({method:req.method||'',url:req.url||'/',headers,body:Buffer.concat(chunks)});
   res.writeHead(out.status,out.headers);res.end(Buffer.from(out.body));
  }catch(e){const out=json({error:String(e)},400);if(!res.headersSent)res.writeHead(out.status,out.headers);res.end(Buffer.from(out.body));}
 });
}
export function openNodeBrowser(url:string){
 const cmd=process.platform==='win32'?'rundll32':process.platform==='darwin'?'open':'xdg-open';
 const args=process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url];
 const child=spawn(cmd,args,{stdio:'ignore',detached:true});child.on('error',e=>console.warn('Open browser:',e.message));child.unref();
}
