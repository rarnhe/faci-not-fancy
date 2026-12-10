/** Byte primitives shared by Node, JavaScriptCore and classic JScript. */
export type Bytes=Uint8Array|number[];
/** Read-only zero-copy slice, including classic JScript number[] storage. */
export interface ByteSpan {data:Bytes;offset:number;length:number}
export type ByteView=Bytes|ByteSpan;
export function isByteSpan(value:ByteView):value is ByteSpan{
 return !Array.isArray(value)&&!(typeof Uint8Array!=='undefined'&&value instanceof Uint8Array);
}
export function byteSpan(data:Bytes,start:number,end:number):ByteSpan{
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>data.length)throw Error('Byte range outside input');
 return {data,offset:start,length:end-start};
}
export function materializeBytes(view:ByteView):Bytes{
 return isByteSpan(view)?sliceBytes(view.data,view.offset,view.offset+view.length):view;
}
function rawRange(view:ByteView){return isByteSpan(view)?{raw:view.data,shift:view.offset}:{raw:view,shift:0};}

export function bytes(n:number):Bytes{return typeof Uint8Array==='undefined'?new Array<number>(n):new Uint8Array(n);}
const ALPHABET='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64(data:ByteView):string{
 const {raw,shift}=rawRange(data);
 const chunks:string[]=[];let s='';
 for(let i=0;i<data.length;i+=3){
  const a=raw[shift+i],b=i+1<data.length?raw[shift+i+1]:0,c=i+2<data.length?raw[shift+i+2]:0;
  s+=ALPHABET.charAt(a>>>2)+ALPHABET.charAt((a&3)<<4|b>>>4)+(i+1<data.length?ALPHABET.charAt((b&15)<<2|c>>>6):'=')+(i+2<data.length?ALPHABET.charAt(c&63):'=');
  if(s.length>=16384){chunks.push(s);s='';}
 }
 chunks.push(s);return chunks.join('');
}
export function unbase64(text:string):Bytes{
 const s=text.replace(/\s/g,'');if(s.length%4||/[^A-Za-z0-9+/=]/.test(s)||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('Invalid Base64');
 const n=s.length?((s.length/4)*3-(s.charAt(s.length-1)==='='?1:0)-(s.charAt(s.length-2)==='='?1:0)):0;
 const out=bytes(n);let j=0;
 for(let i=0;i<s.length;i+=4){const a=ALPHABET.indexOf(s.charAt(i)),b=ALPHABET.indexOf(s.charAt(i+1)),c=ALPHABET.indexOf(s.charAt(i+2))&63,d=ALPHABET.indexOf(s.charAt(i+3))&63;if(j<n)out[j++]=a<<2|b>>>4;if(j<n)out[j++]=(b&15)<<4|c>>>2;if(j<n)out[j++]=(c&3)<<6|d;}
 return out;
}
export function utf8(text:string):Bytes{
 const escaped=encodeURIComponent(text),out:number[]=[];
 for(let i=0;i<escaped.length;i++){if(escaped.charAt(i)==='%'){out.push(parseInt(escaped.slice(i+1,i+3),16));i+=2;}else out.push(escaped.charCodeAt(i));}
 if(typeof Uint8Array==='undefined')return out;
 return new Uint8Array(out);
}
export function utf8Text(data:ByteView):string{
 const {raw,shift}=rawRange(data);
 // Decode Unicode without TextDecoder, preserving BOM and rejecting invalid UTF-8.
 let s='',pieces:string[]=[];
 for(let i=0;i<data.length;){
  const a=raw[shift+i++];let code=a,n=0,min=0;
  if(a>=0xf0&&a<=0xf4){code=a&7;n=3;min=0x10000;}
  else if(a>=0xe0&&a<=0xef){code=a&15;n=2;min=0x800;}
  else if(a>=0xc2&&a<=0xdf){code=a&31;n=1;min=0x80;}
  else if(a>=0x80)throw Error('Invalid UTF-8');
  for(let j=0;j<n;j++){const b=raw[shift+i++];if(b===undefined||(b&192)!==128)throw Error('Invalid UTF-8 continuation');code=(code<<6)|(b&63);}
  if(code<min||code>0x10ffff||(code>=0xd800&&code<=0xdfff))throw Error('Invalid Unicode scalar');
  if(code>0xffff){code-=0x10000;s+=String.fromCharCode(0xd800+(code>>>10),0xdc00+(code&1023));}else s+=String.fromCharCode(code);
  if(s.length>=8192){pieces.push(s);s='';}
 }
 pieces.push(s);return pieces.join('');
}
/**
 * Return a bounded byte range.
 * Typed arrays use a zero-copy view; classic JScript's number[] uses the
 * engine-native Array.slice copy because WSH has no TypedArray support.
 * Callers must treat Uint8Array results as read-only views of the source.
 */
export function sliceBytes(data:Bytes,start:number,end:number):Bytes{
 if(start<0||end<start||end>data.length)throw Error('Byte range outside input');
 if(typeof Uint8Array!=='undefined'&&data instanceof Uint8Array)
  return data.subarray(start,end);
 return (data as number[]).slice(start,end);
}
const crcTables:number[][]=[];
for(let k=0;k<8;k++){
 const table:number[]=[];
 for(let i=0;i<256;i++){
  let value=i;
  if(k===0){for(let bit=0;bit<8;bit++)value=value>>>1^((value&1)?0xedb88320:0);}
  else{value=crcTables[k-1][i];value=value>>>8^crcTables[0][value&255];}
  table.push(value);
 }
 crcTables.push(table);
}
function crc32Reference(data:ByteView):number{
 const {raw,shift}=rawRange(data);
 const table=crcTables[0];let crc=0xffffffff;
 for(let i=0;i<data.length;i++)crc=crc>>>8^table[(crc^raw[shift+i])&255];
 return (crc^0xffffffff)>>>0;
}
/** Production CRC32: IEEE 802.3 / ZIP CRC-32, processed eight bytes per iteration. */
export function crc32(data:ByteView):number{
 const {raw,shift}=rawRange(data);
 const t0=crcTables[0],t1=crcTables[1],t2=crcTables[2],t3=crcTables[3],t4=crcTables[4],t5=crcTables[5],t6=crcTables[6],t7=crcTables[7];
 let crc=0xffffffff,i=0;
 for(;i+8<=data.length;i+=8){
  crc^=raw[shift+i]|raw[shift+i+1]<<8|raw[shift+i+2]<<16|raw[shift+i+3]<<24;
  crc=t7[crc&255]^t6[(crc>>>8)&255]^t5[(crc>>>16)&255]^t4[crc>>>24]^t3[raw[shift+i+4]]^t2[raw[shift+i+5]]^t1[raw[shift+i+6]]^t0[raw[shift+i+7]];
 }
 for(;i<data.length;i++)crc=crc>>>8^t0[(crc^raw[shift+i])&255];
 return (crc^0xffffffff)>>>0;
}

/**
 * Profile-only CRC32 comparison. Production ZIP validation continues to call
 * crc32(); candidates are never selected or used for validation.
 */
export function profileCrc32Candidates(inputs:ByteView[],record:(name:string,elapsed:number)=>void,recordValue:(name:string,value:number,unit:string)=>void):void{
 const slicing4=(data:ByteView):number=>{
  const {raw,shift}=rawRange(data);
  const t0=crcTables[0],t1=crcTables[1],t2=crcTables[2],t3=crcTables[3];let crc=0xffffffff,i=0;
  for(;i+4<=data.length;i+=4){
   crc^=raw[shift+i]|raw[shift+i+1]<<8|raw[shift+i+2]<<16|raw[shift+i+3]<<24;
   crc=t3[crc&255]^t2[(crc>>>8)&255]^t1[(crc>>>16)&255]^t0[crc>>>24];
  }
  for(;i<data.length;i++)crc=crc>>>8^t0[(crc^raw[shift+i])&255];
  return (crc^0xffffffff)>>>0;
 };
 const unroll8=(data:ByteView):number=>{
  const {raw,shift}=rawRange(data);
  const t0=crcTables[0];let crc=0xffffffff,i=0;
  for(;i+8<=data.length;i+=8){
   crc=crc>>>8^t0[(crc^raw[shift+i])&255];
   crc=crc>>>8^t0[(crc^raw[shift+i+1])&255];
   crc=crc>>>8^t0[(crc^raw[shift+i+2])&255];
   crc=crc>>>8^t0[(crc^raw[shift+i+3])&255];
   crc=crc>>>8^t0[(crc^raw[shift+i+4])&255];
   crc=crc>>>8^t0[(crc^raw[shift+i+5])&255];
   crc=crc>>>8^t0[(crc^raw[shift+i+6])&255];
   crc=crc>>>8^t0[(crc^raw[shift+i+7])&255];
  }
  for(;i<data.length;i++)crc=crc>>>8^t0[(crc^raw[shift+i])&255];
  return (crc^0xffffffff)>>>0;
 };
 const algorithms:{name:string;run:(data:ByteView)=>number}[]=[
  {name:'slicing-by-1',run:crc32Reference},
  {name:'slicing-by-4',run:slicing4},
  {name:'slicing-by-8',run:crc32},
  {name:'unroll-by-8',run:unroll8}
 ];
 let totalBytes=0;for(const input of inputs)totalBytes+=input.length;
 const expected:number[]=[];for(let i=0;i<inputs.length;i++)expected[i]=crc32Reference(inputs[i]);
 let expectedCombined=0;for(let i=0;i<expected.length;i++)expectedCombined=(expectedCombined^expected[i])>>>0;
 for(const algorithm of algorithms){
  let value=0;for(let i=0;i<inputs.length;i++)value=(value^algorithm.run(inputs[i]))>>>0;
  if(value!==expectedCombined)throw Error('CRC32 profile correctness mismatch: '+algorithm.name);
 }
 const rounds=3,timings:number[][]=[[],[],[],[]];
 recordValue('zip.crc32.bench.rounds',rounds,'rounds');
 recordValue('zip.crc32.bench.xlsx.entries',inputs.length,'entries');
 recordValue('zip.crc32.bench.xlsx.bytes',totalBytes,'bytes');
 for(let round=0;round<rounds;round++){
  for(let slot=0;slot<algorithms.length;slot++){
   const index=(slot+round)%algorithms.length,algorithm=algorithms[index],started=Date.now();let value=0;
   for(let i=0;i<inputs.length;i++)value=(value^algorithm.run(inputs[i]))>>>0;
   const elapsed=Date.now()-started;
   if(value!==expectedCombined)throw Error('CRC32 profile result changed during benchmark: '+algorithm.name);
   timings[index].push(elapsed);
  }
 }
 for(let i=0;i<algorithms.length;i++){
  timings[i].sort((a,b)=>a-b);
  record('zip.crc32.bench.xlsx.'+algorithms[i].name,timings[i][Math.floor(rounds/2)]);
 }
}

const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
function r(x:number,n:number){return x>>>n|x<<(32-n);}
export function sha256(data:ByteView):string{
 const {raw,shift}=rawRange(data);
 const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],w=new Array<number>(64);
 const end=Math.ceil((data.length+9)/64)*64,bits=data.length*8;
 const at=(i:number)=>i<data.length?raw[shift+i]:i===data.length?128:i>=end-8?Math.floor(bits/Math.pow(256,end-1-i))&255:0;
 for(let p=0;p<end;p+=64){
  for(let i=0;i<16;i++){const j=p+i*4;w[i]=at(j)<<24|at(j+1)<<16|at(j+2)<<8|at(j+3);}
  for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(r(a,7)^r(a,18)^a>>>3)+w[i-7]+(r(b,17)^r(b,19)^b>>>10))|0;}
  let a=h[0],b=h[1],c=h[2],d=h[3],e=h[4],f=h[5],g=h[6],z=h[7];
  for(let i=0;i<64;i++){const t1=(z+(r(e,6)^r(e,11)^r(e,25))+((e&f)^(~e&g))+K[i]+w[i])|0,t2=((r(a,2)^r(a,13)^r(a,22))+((a&b)^(a&c)^(b&c)))|0;z=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;}
  const v=[a,b,c,d,e,f,g,z];for(let i=0;i<8;i++)h[i]=(h[i]+v[i])|0;
 }
 return h.map(x=>('00000000'+(x>>>0).toString(16)).slice(-8)).join('');
}
