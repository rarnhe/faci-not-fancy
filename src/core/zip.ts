import {bytes,crc32,sliceBytes,utf8Text,type Bytes} from './binary.ts';
const MAX=64*1024*1024,TOTAL=256*1024*1024;
function u16(b:Bytes,p:number){if(p<0||p+2>b.length)throw Error('Truncated ZIP');return b[p]|b[p+1]<<8;}
function u32(b:Bytes,p:number){return (u16(b,p)|u16(b,p+2)<<16)>>>0;}
// RFC 1951: bounded raw DEFLATE decoder (stored, fixed and dynamic blocks).
export function inflateRaw(input:Bytes,length:number):Bytes{
 if(length<0||length>MAX)throw Error('Inflate size limit');
 const out=bytes(length);let bit=0,pos=0;
 const read=(n:number)=>{if(bit+n>input.length*8)throw Error('Truncated DEFLATE');let v=0;for(let i=0;i<n;i++,bit++)v|=((input[bit>>>3]>>>(bit&7))&1)<<i;return v;};
 const emit=(v:number)=>{if(pos>=length)throw Error('DEFLATE output exceeds declared size');out[pos++]=v;};
 function tree(lens:number[]){
  const count=new Array<number>(16),next=new Array<number>(16),table:{[key:string]:number}={};
  for(let i=0;i<16;i++)count[i]=0;
  for(let i=0;i<lens.length;i++){if(lens[i]<0||lens[i]>15)throw Error('Invalid Huffman length');if(lens[i])count[lens[i]]++;}
  let code=0;for(let i=1;i<=15;i++){code=(code+count[i-1])<<1;next[i]=code;if(code+count[i]>(1<<i))throw Error('Oversubscribed Huffman tree');}
  for(let i=0;i<lens.length;i++)if(lens[i]){const n=lens[i],c=next[n]++;table['$'+n+':'+c]=i;}
  return table;
 }
 function symbol(t:{[key:string]:number}){let v=0;for(let i=1;i<=15;i++){v=v<<1|read(1);const s=t['$'+i+':'+v];if(s!==undefined)return s;}throw Error('Invalid Huffman code');}
 const lb=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258],le=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0],db=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577],de=[0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
 let last=0;
 do{
  last=read(1);const type=read(2);
  if(type===0){bit=Math.ceil(bit/8)*8;const n=read(16),inv=read(16);if((n^inv)!==65535)throw Error('Bad stored DEFLATE block');for(let i=0;i<n;i++)emit(read(8));continue;}
  let ll:number[]=[],dd:number[]=[];
  if(type===1){for(let i=0;i<288;i++)ll.push(i<144?8:i<256?9:i<280?7:8);for(let i=0;i<32;i++)dd.push(5);}
  else if(type===2){
   const nl=read(5)+257,nd=read(5)+1,nc=read(4)+4,order=[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15],cl=new Array<number>(19);
   for(let i=0;i<19;i++)cl[i]=0;for(let i=0;i<nc;i++)cl[order[i]]=read(3);
   const ct=tree(cl),all:number[]=[];
   while(all.length<nl+nd){const v=symbol(ct);if(v<16)all.push(v);else{if(v===16&&!all.length)throw Error('Invalid code repeat');const n=v===16?read(2)+3:v===17?read(3)+3:read(7)+11,repeat=v===16?all[all.length-1]:0;if(all.length+n>nl+nd)throw Error('Code repeat overflow');for(let i=0;i<n;i++)all.push(repeat);}}
   ll=all.slice(0,nl);dd=all.slice(nl);
  }else throw Error('Reserved DEFLATE block');
  if(!ll[256])throw Error('Missing DEFLATE end code');
  const lt=tree(ll),dt=tree(dd);
  for(;;){const s=symbol(lt);if(s<256){emit(s);continue;}if(s===256)break;if(s>285)throw Error('Invalid length code');const n=lb[s-257]+read(le[s-257]),d=symbol(dt);if(d>29)throw Error('Invalid distance code');const dist=db[d]+read(de[d]);if(dist>pos)throw Error('Invalid DEFLATE distance');for(let i=0;i<n;i++)emit(out[pos-dist]);}
 }while(!last);
 if(pos!==length)throw Error('DEFLATE output length mismatch');return out;
}
export function unzipPackage(data:Bytes):Map<string,Bytes>{
 if(data.length>256*1024*1024)throw Error('ZIP input size limit');
 let end=-1;for(let p=data.length-22;p>=Math.max(0,data.length-65557);p--)if(u32(data,p)===0x06054b50&&p+22+u16(data,p+20)===data.length){end=p;break;}
 if(end<0||u16(data,end+4)||u16(data,end+6))throw Error('Missing or multi-disk ZIP directory');
 const count=u16(data,end+10),size=u32(data,end+12),offset=u32(data,end+16);
 if(count!==u16(data,end+8)||count===65535||offset+size!==end)throw Error('ZIP64 or inconsistent directory unsupported');
 const result=new Map<string,Bytes>();let p=offset,total=0;
 for(let i=0;i<count;i++){
  if(p+46>end||u32(data,p)!==0x02014b50)throw Error('Invalid ZIP directory entry');
  const flags=u16(data,p+8),method=u16(data,p+10),crc=u32(data,p+16),packed=u32(data,p+20),length=u32(data,p+24),nl=u16(data,p+28),xl=u16(data,p+30),cl=u16(data,p+32),local=u32(data,p+42);
  if(p+46+nl+xl+cl>end)throw Error('Truncated central name');
  const name=utf8Text(sliceBytes(data,p+46,p+46+nl));p+=46+nl+xl+cl;
  if(!/^xl\/(?:.*\.xml|.*\.rels|media\/[^/]+)$/i.test(name))continue;
  if(/[\\:\x00]/.test(name)||/(?:^|\/)\.\.?(?:\/|$)/.test(name)||flags&1||result.has(name)||length>MAX||total+length>TOTAL)throw Error('Invalid or oversized ZIP member: '+name);
  if(local+30>offset||u32(data,local)!==0x04034b50||u16(data,local+8)!==method)throw Error('Invalid local ZIP entry');
  const start=local+30+u16(data,local+26)+u16(data,local+28);
  if(start+packed>offset)throw Error('ZIP member exceeds archive');
  const compressed=sliceBytes(data,start,start+packed),value=method===0?compressed:method===8?inflateRaw(compressed,length):null;
  if(!value||value.length!==length||crc32(value)!==crc)throw Error('ZIP CRC/size/method failure: '+name);
  total+=length;result.set(name,value);
 }
 if(p!==end)throw Error('Invalid ZIP directory length');return result;
}
