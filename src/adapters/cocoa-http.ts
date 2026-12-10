import {LIFECYCLE_CHECK_MS} from '../core/lifecycle.ts';
import {base64,type Bytes,bytes} from '../shared/binary.ts';
import {readHttpRequest,wireHeader} from '../shared/http-wire.ts';
import {json} from '../core/application.ts';
import type {HttpHandler} from '../ports/http-port.ts';
import type {StartupDiagnostics} from '../shared/performance.ts';
declare const ObjC:any;
declare const $:any;
/** Direct Darwin TCP calls through JXA's C bridge. No child HTTP server. */
export function serveCocoaHttp(port:number,handler:HttpHandler,ready:(port:number)=>void,shouldStop:()=>boolean,diagnostics?:StartupDiagnostics){
 ObjC.import('Foundation');
 const bind=(name:string,ret:string,args:string[])=>ObjC.bindFunction(name,[ret,args]);
 bind('socket','int',['int','int','int']);bind('bind','int',['int','void*','int']);
 bind('listen','int',['int','int']);bind('accept','int',['int','void*','void*']);
 bind('poll','int',['void*','int','int']);
 bind('getsockname','int',['int','void*','void*']);bind('setsockopt','int',['int','int','int','void*','int']);
 bind('malloc','void*',['long']);bind('free','void',['void*']);bind('read','long',['int','void*','long']);bind('close','int',['int']);
 const memory=(values:number[])=>{const p=$.malloc(values.length);for(let i=0;i<values.length;i++)p[i]=values[i];return p;};
 const fd=Number($.socket(2,1,0));if(fd<0)throw Error('socket() failed');
 const addr=memory([16,2,port>>>8,port&255,127,0,0,1,0,0,0,0,0,0,0,0]),len=memory([16,0,0,0]),one=memory([1,0,0,0]),timeout=memory([5,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]);
 const buffer=$.malloc(65536);
 // Darwin struct pollfd: int fd, short events, short revents (8 bytes).
 const pollfd=memory([fd&255,(fd>>>8)&255,(fd>>>16)&255,(fd>>>24)&255,1,0,0,0]);
 try{
  $.setsockopt(fd,0xffff,4,one,4); // SO_REUSEADDR
  if(Number($.bind(fd,addr,16))!==0||Number($.listen(fd,32))!==0||Number($.getsockname(fd,addr,len))!==0)throw Error('Cannot listen on 127.0.0.1:'+port);
  ready((Number(addr[2])&255)*256+(Number(addr[3])&255));
  while(!shouldStop()){
   const available=Number($.poll(pollfd,1,LIFECYCLE_CHECK_MS));
   if(available===0)continue;
   if(available<0)throw Error('poll() failed');
   const client=Number($.accept(fd,null,null));if(client<0)throw Error('accept() failed');
   try{
    $.setsockopt(client,0xffff,0x1022,one,4); // SO_NOSIGPIPE
    $.setsockopt(client,0xffff,0x1006,timeout,16); // SO_RCVTIMEO
    $.setsockopt(client,0xffff,0x1005,timeout,16); // SO_SNDTIMEO
    const read=():Bytes|null=>{
     const n=Number($.read(client,buffer,65536));if(n<=0)return null;
     const out=bytes(n);for(let i=0;i<n;i++)out[i]=Number(buffer[i])&255;return out;
    };
    let res;try{const req=readHttpRequest(read);if(!req)continue;res=handler(req);}catch(e){res=json({error:String(e)},400);}
    const p=res.body;
     const started=Date.now();
     const data=p.kind==='text'?$.NSString.stringWithString(p.data).dataUsingEncoding($.NSUTF8StringEncoding):$.NSData.alloc.initWithBase64EncodedStringOptions(p.kind==='base64'?p.data:base64(p.data),0);
     diagnostics?.recordDeferred('http.response.payload.prepare',Date.now()-started);
     const header=$.NSString.stringWithString(wireHeader(res,Number(data.length))).dataUsingEncoding($.NSUTF8StringEncoding);
    const handle=$.NSFileHandle.alloc.initWithFileDescriptorCloseOnDealloc(client,false);
    handle.writeData(header);handle.writeData(data);
    diagnostics?.recordDeferred('http.response.total.'+p.kind,Date.now()-started);
   }catch(e){console.log('HTTP connection closed: '+String(e));}
   finally{$.close(client);}
  }
 }finally{$.free(pollfd);$.free(buffer);$.free(addr);$.free(len);$.free(one);$.free(timeout);$.close(fd);}
}
