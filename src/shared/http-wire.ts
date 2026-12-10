import {bytes,sliceBytes,utf8,utf8Text,unbase64,materializeBytes,type Bytes} from './binary.ts';
import type {HttpRequest,HttpResponse,Payload} from '../ports/http-port.ts';
const HEAD_LIMIT=64*1024,BODY_LIMIT=2*1024*1024;
export function decodeHeader(raw:Bytes){
 const lines=utf8Text(raw).split('\r\n'),start=lines.shift()||'',m=/^([A-Z]+) (\/[^\s]*) HTTP\/1\.[01]$/.exec(start);
 if(!m)throw Error('Invalid HTTP request line');
 const headers:{[key:string]:string}={};
 for(let i=0;i<lines.length;i++){const line=lines[i];if(!line)continue;const p=line.indexOf(':');if(p<1)throw Error('Invalid header');const name=line.slice(0,p).toLowerCase(),value=line.slice(p+1).trim();if(!/^[a-z0-9-]+$/.test(name)||headers[name]!==undefined)throw Error('Invalid or duplicate header');headers[name]=value;}
 if(headers['transfer-encoding'])throw Error('Transfer-Encoding unsupported');
 if(headers['content-length']!==undefined&&!/^\d+$/.test(headers['content-length']))throw Error('Invalid body length');
 const len=headers['content-length']===undefined?0:Number(headers['content-length']);
 if(!Number.isSafeInteger(len)||len<0||len>BODY_LIMIT)throw Error('Invalid body length');
 return {method:m[1],url:m[2],headers,length:len};
}
export function readHttpRequest(read:()=>Bytes|null):HttpRequest|null{
 const header:number[]=[];let parsed:ReturnType<typeof decodeHeader>|null=null,body:Bytes|null=null,pos=0;
 for(;;){
  const chunk=read();if(!chunk||!chunk.length){if(!header.length&&!parsed)return null;throw Error('Incomplete HTTP request');}
  let i=0;
  if(!parsed){
   for(;i<chunk.length;i++){
    header.push(chunk[i]);const n=header.length;if(n>HEAD_LIMIT)throw Error('HTTP headers too large');
    if(n>=4&&header[n-4]===13&&header[n-3]===10&&header[n-2]===13&&header[n-1]===10){parsed=decodeHeader(header.slice(0,-4));body=bytes(parsed.length);i++;break;}
   }
  }
  if(parsed&&body){
   for(;i<chunk.length&&pos<body.length;i++)body[pos++]=chunk[i];
   if(pos===body.length)return {method:parsed.method,url:parsed.url,headers:parsed.headers,body};
  }
 }
}
export function parseHttpRequest(raw:Bytes){let consumed=false;return readHttpRequest(()=>{if(consumed)return null;consumed=true;return raw;});}
export function payloadBytes(p:Payload):Bytes{return p.kind==='bytes'?materializeBytes(p.data):p.kind==='text'?utf8(p.data):unbase64(p.data);}
export function wireHeader(res:HttpResponse,length:number):string{
 const reasons:{[code:number]:string}={200:'OK',302:'Found',400:'Bad Request',403:'Forbidden',404:'Not Found',405:'Method Not Allowed',409:'Conflict',415:'Unsupported Media Type',500:'Internal Server Error'};
 return 'HTTP/1.1 '+res.status+' '+(reasons[res.status]||'Response')+'\r\n'+Object.keys(res.headers).map(k=>k+': '+res.headers[k]+'\r\n').join('')+'Content-Length: '+length+'\r\nConnection: close\r\n\r\n';
}
export function wireResponse(res:HttpResponse):Bytes{
 const body=payloadBytes(res.body),header=utf8(wireHeader(res,body.length));
 const out=bytes(header.length+body.length);for(let i=0;i<header.length;i++)out[i]=header[i];for(let i=0;i<body.length;i++)out[header.length+i]=body[i];return out;
}
