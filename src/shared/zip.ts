import {bytes,crc32,byteSpan,utf8Text,type Bytes,type ByteView} from './binary.ts';
const MAX=64*1024*1024,TOTAL=256*1024*1024;
function u16(b:Bytes,p:number){if(p<0||p+2>b.length)throw Error('Truncated ZIP');return b[p]|b[p+1]<<8;}
function u32(b:Bytes,p:number){return (u16(b,p)|u16(b,p+2)<<16)>>>0;}
// RFC 1951: bounded raw DEFLATE decoder (stored, fixed and dynamic blocks).
type Huffman={root:number[],extra:number[][],width:number};
let fixedL:Huffman|undefined,fixedD:Huffman|undefined;
export function inflateRaw(input:Bytes,length:number,start=0,size=input.length-start):Bytes{
 if(length<0||length>MAX)throw Error('Inflate size limit');
 if(start<0||size<0||start+size>input.length)throw Error('Invalid DEFLATE range');
 const out=bytes(length),end=start+size;let cursor=start,pos=0,hold=0,bits=0;
 function fill(n:number){while(bits<n&&cursor<end){hold|=input[cursor++]<<bits;bits+=8;}}
 function read(n:number){fill(n);if(bits<n)throw Error('Truncated DEFLATE');const v=hold&((1<<n)-1);hold>>>=n;bits-=n;return v;}
 function tree(lens:number[],limit=9):Huffman{
  const count=new Array<number>(16),next=new Array<number>(16);
  let max=0;for(let i=0;i<16;i++)count[i]=0;
  for(let i=0;i<lens.length;i++){const n=lens[i];if(n<0||n>15)throw Error('Invalid Huffman length');if(n){count[n]++;if(n>max)max=n;}}
  let code=0;for(let i=1;i<=15;i++){code=(code+count[i-1])<<1;next[i]=code;if(code+count[i]>(1<<i))throw Error('Oversubscribed Huffman tree');}
  const width=Math.min(limit,Math.max(1,max)),cap=1<<width,root=new Array<number>(cap),extra:number[][]=[];
  const codes:number[]=[],widths:number[]=[];
  for(let i=0;i<lens.length;i++){const n=lens[i];if(!n)continue;let c=next[n]++,rev=0;for(let j=0;j<n;j++){rev=(rev<<1)|(c&1);c>>>=1;}codes[i]=rev;if(n>width){const k=rev&(cap-1);widths[k]=Math.max(widths[k]||0,n-width);}}
  for(let k=0;k<cap;k++){if(widths[k]){root[k]=-((extra.length<<4)|widths[k]);extra.push(new Array<number>(1<<widths[k]));}else root[k]=0;}
  for(let i=0;i<lens.length;i++){const n=lens[i];if(!n)continue;const rev=codes[i],entry=(i<<4)|n;if(n<=width){for(let k=rev;k<cap;k+=1<<n)root[k]=entry;}else{const marker=-root[rev&(cap-1)],sub=extra[marker>>>4];for(let k=rev>>>width;k<sub.length;k+=1<<(n-width))sub[k]=entry;}}
  return {root,extra,width};
 }
 function symbol(t:Huffman){fill(t.width);let e=t.root[hold&((1<<t.width)-1)];if(e<0){const m=-e,w=m&15;fill(t.width+w);e=t.extra[m>>>4][(hold>>>t.width)&((1<<w)-1)];}if(!e)throw Error('Invalid Huffman code');const n=e&15;if(bits<n)throw Error('Truncated DEFLATE');hold>>>=n;bits-=n;return e>>>4;}
 const lb=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258],le=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0],db=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577],de=[0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
 let last=0;
 do{
  last=read(1);const type=read(2);
  if(type===0){read(bits&7);const n=read(16),inv=read(16);if((n^inv)!==65535)throw Error('Bad stored DEFLATE block');if(pos+n>length)throw Error('DEFLATE output exceeds declared size');const stop=pos+n;while(pos<stop&&bits>=8)out[pos++]=read(8);if(cursor+stop-pos>end)throw Error('Truncated DEFLATE');while(pos<stop)out[pos++]=input[cursor++];continue;}
  let ll:number[]=[],dd:number[]=[];
  if(type===1&&!fixedL){for(let i=0;i<288;i++)ll.push(i<144?8:i<256?9:i<280?7:8);for(let i=0;i<32;i++)dd.push(5);}
  else if(type===2){
   const nl=read(5)+257,nd=read(5)+1,nc=read(4)+4,order=[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15],cl=new Array<number>(19);
   for(let i=0;i<19;i++)cl[i]=0;for(let i=0;i<nc;i++)cl[order[i]]=read(3);
   const ct=tree(cl),all:number[]=[];
   while(all.length<nl+nd){const v=symbol(ct);if(v<16)all.push(v);else{if(v===16&&!all.length)throw Error('Invalid code repeat');const n=v===16?read(2)+3:v===17?read(3)+3:read(7)+11,repeat=v===16?all[all.length-1]:0;if(all.length+n>nl+nd)throw Error('Code repeat overflow');for(let i=0;i<n;i++)all.push(repeat);}}
   ll=all.slice(0,nl);dd=all.slice(nl);
  }else if(type!==1)throw Error('Reserved DEFLATE block');
  if(type!==1&&!ll[256])throw Error('Missing DEFLATE end code');
  const lt=type===1?(fixedL||(fixedL=tree(ll))):tree(ll),dt=type===1?(fixedD||(fixedD=tree(dd,6))):tree(dd,6);
  for(;;){const s=symbol(lt);if(s<256){if(pos>=length)throw Error('DEFLATE output exceeds declared size');out[pos++]=s;continue;}if(s===256)break;if(s>285)throw Error('Invalid length code');const n=lb[s-257]+read(le[s-257]),d=symbol(dt);if(d>29)throw Error('Invalid distance code');const dist=db[d]+read(de[d]);if(dist>pos)throw Error('Invalid DEFLATE distance');if(pos+n>length)throw Error('DEFLATE output exceeds declared size');let src=pos-dist,stop=pos+n;while(pos+4<=stop){out[pos++]=out[src++];out[pos++]=out[src++];out[pos++]=out[src++];out[pos++]=out[src++];}while(pos<stop)out[pos++]=out[src++];}
 }while(!last);
 if(pos!==length)throw Error('DEFLATE output length mismatch');return out;
}
export interface ZipProfile {record(name:string,elapsed:number):void;recordValue(name:string,value:number,unit:string):void}
export function unzipPackage(data:Bytes,profile?:ZipProfile):Map<string,ByteView>{
 const elapsed:Record<string,number>={open:0,enumerate:0,read:0,inflate:0,decode:0,crc32:0};
 let entryCount=0,compressedBytes=0,uncompressedBytes=0;
 const now=()=>Date.now(),add=(name:string,start:number)=>{elapsed[name]+=Math.max(0,Date.now()-start);};
 if(data.length>256*1024*1024)throw Error('ZIP input size limit');
 const openStarted=now();let end=-1;for(let p=data.length-22;p>=Math.max(0,data.length-65557);p--)if(u32(data,p)===0x06054b50&&p+22+u16(data,p+20)===data.length){end=p;break;}
 if(end<0||u16(data,end+4)||u16(data,end+6))throw Error('Missing or multi-disk ZIP directory');
 const count=u16(data,end+10),size=u32(data,end+12),offset=u32(data,end+16);
 if(count!==u16(data,end+8)||count===65535||offset+size!==end)throw Error('ZIP64 or inconsistent directory unsupported');
 add('open',openStarted);const result=new Map<string,ByteView>();let p=offset,total=0,spanCount=0,referencedBytes=0;
 for(let i=0;i<count;i++){
  const enumerateStarted=now();if(p+46>end||u32(data,p)!==0x02014b50)throw Error('Invalid ZIP directory entry');
  const flags=u16(data,p+8),method=u16(data,p+10),crc=u32(data,p+16),packed=u32(data,p+20),length=u32(data,p+24),nl=u16(data,p+28),xl=u16(data,p+30),cl=u16(data,p+32),local=u32(data,p+42);
  if(p+46+nl+xl+cl>end)throw Error('Truncated central name');
  const decodeStarted=now(),name=utf8Text(byteSpan(data,p+46,p+46+nl));add('decode',decodeStarted);p+=46+nl+xl+cl;add('enumerate',enumerateStarted);
  if(!/^ppt\/(?:.*\.xml|.*\.rels|media\/[^/]+)$/i.test(name))continue;
  entryCount++;compressedBytes+=packed;uncompressedBytes+=length;
  if(/[\\:\x00]/.test(name)||/(?:^|\/)\.\.?(?:\/|$)/.test(name)||flags&1||result.has(name)||length>MAX||total+length>TOTAL)throw Error('Invalid or oversized ZIP member: '+name);
  const readStarted=now();if(local+30>offset||u32(data,local)!==0x04034b50||u16(data,local+8)!==method)throw Error('Invalid local ZIP entry');
  const start=local+30+u16(data,local+26)+u16(data,local+28);if(start+packed>offset)throw Error('ZIP member exceeds archive');
  let value:ByteView|null=null;if(method===0){value=byteSpan(data,start,start+packed);spanCount++;referencedBytes+=packed;add('read',readStarted);}else if(method===8){add('read',readStarted);const inflateStarted=now();value=inflateRaw(data,length,start,packed);add('inflate',inflateStarted);}else add('read',readStarted);
  const crcStarted=now(),actual=value?crc32(value):0;add('crc32',crcStarted);if(!value||value.length!==length||actual!==crc)throw Error('ZIP CRC/size/method failure: '+name);
  total+=length;result.set(name,value);
 }
 if(p!==end)throw Error('Invalid ZIP directory length');
 if(profile){profile.record('zip.open',elapsed.open);profile.record('zip.entries.enumerate',elapsed.enumerate);profile.record('zip.entry.read',elapsed.read);profile.record('zip.entry.inflate',elapsed.inflate);profile.record('zip.entry.decode',elapsed.decode);profile.record('zip.entry.crc32',elapsed.crc32);profile.recordValue('zip.entry.count',entryCount,'entries');profile.recordValue('zip.entry.read.spans',spanCount,'entries');profile.recordValue('zip.entry.read.referenced_bytes',referencedBytes,'bytes');profile.recordValue('zip.entry.read.copied_bytes',0,'bytes');profile.recordValue('zip.bytes.compressed',compressedBytes,'bytes');profile.recordValue('zip.bytes.uncompressed',uncompressedBytes,'bytes');}
 return result;
}
