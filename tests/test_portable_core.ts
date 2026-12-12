import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {deflateRawSync,constants} from 'node:zlib';
import {utf8,utf8Text,base64,unbase64,sha256,sliceBytes,crc32,profileCrc32Candidates,byteSpan,isByteSpan,materializeBytes} from '../src/shared/binary.ts';
import {inflateRaw,unzipPackage} from '../src/shared/zip.ts';
import {exactAdd,exactSub,exactMul,roundRatio} from '../src/shared/exact-integer.ts';
import {parsePackage} from '../src/core/xlsx_spatial.ts';
import {createNodeXmlPort} from '../src/adapters/node-xml.ts';
import {parseHttpRequest,readHttpRequest,wireResponse} from '../src/shared/http-wire.ts';
import {json} from '../src/core/application.ts';
import {gifWorkbook,zip} from './gif_workbook_fixture.ts';
test('ByteSpan preserves classic array identity and bounded algorithms',()=>{
 const source=[9,10,20,30,40,50,9];
 const span=byteSpan(source,1,6);
 assert.equal(isByteSpan(span),true);
 assert.equal(span.data,source);
 const compared=new Uint8Array([10,20,30,40,50]);
 assert.equal(utf8Text(byteSpan([0,65,66,67,0],1,4)),'ABC');
 assert.equal(crc32(span),crc32(compared));
 assert.equal(sha256(span),sha256(compared));
 assert.equal(base64(span),base64(compared));
 assert.deepEqual(materializeBytes(span),[10,20,30,40,50]);
 assert.throws(()=>byteSpan(source,1,99),/range/);
});
test('sliceBytes uses zero-copy Uint8Array views and native Array.slice copies',()=>{
 const typed=new Uint8Array([10,20,30,40,50]),view=sliceBytes(typed,1,4);
 assert.ok(view instanceof Uint8Array);
 assert.deepEqual(Array.from(view),[20,30,40]);
 assert.equal(view.buffer,typed.buffer,'typed-array slicing should share the source buffer');
 assert.equal(view.byteOffset,typed.byteOffset+1);
 view[0]=21;assert.equal(typed[1],21,'typed-array result is a view');
 const legacy=[10,20,30,40,50],copy=sliceBytes(legacy,1,4) as number[];
 assert.deepEqual(copy,[20,30,40]);
 copy[0]=99;assert.equal(legacy[1],20,'classic JScript Array.slice result must be an independent copy');
 assert.deepEqual(sliceBytes(legacy,2,2),[]);
 assert.deepEqual(sliceBytes(typed,5,5),new Uint8Array(0));
 assert.throws(()=>sliceBytes(legacy,-1,2),/Byte range/);
 assert.throws(()=>sliceBytes(legacy,3,2),/Byte range/);
 assert.throws(()=>sliceBytes(legacy,0,6),/Byte range/);
 assert.equal(crc32(utf8('123456789')),0xcbf43926,'CRC32 remains standard after changing byte slicing');
 assert.equal(crc32([49,50,51,52,53,54,55,56,57]),0xcbf43926);
});

test('production Slicing-by-8 CRC32 matches the bitwise reference for empty, aligned and non-aligned byte lengths',()=>{
 const reference=(data:ArrayLike<number>)=>{let crc=0xffffffff;for(let i=0;i<data.length;i++){crc^=data[i];for(let bit=0;bit<8;bit++)crc=crc>>>1^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;};
 assert.equal(crc32([]),0);
 assert.equal(crc32(new Uint8Array(0)),0);
 assert.equal(crc32(utf8('123456789')),0xcbf43926);
 const lengths=[1,2,3,4,5,6,7,8,9,10,15,16,17,23,24,25,31,32,33,63,64,65,255,256,257,1023,1024,1025,65535,65536,65537];
 for(const length of lengths){
  const typed=new Uint8Array(length),plain:number[]=[];
  for(let i=0;i<length;i++){const value=(i*73+length*19+(i>>>3))&255;typed[i]=value;plain.push(value);}
  const expected=reference(plain);
  assert.equal(crc32(plain),expected,'plain Array length '+length);
  assert.equal(crc32(typed),expected,'Uint8Array length '+length);
 }
});

test('portable byte codecs and SHA256 match native Node reference',()=>{
 for(const text of ['', '中文,😀\r\n\ufeff','\u0000\u007f\u0080\u0800𐐷']){
  assert.deepEqual(Buffer.from(utf8(text)),Buffer.from(text));assert.equal(utf8Text(utf8(text)),text);
 }
 for(const n of [0,1,2,3,55,56,63,64,65,1023,65536]){
  const input=randomBytes(n);assert.equal(base64(input),input.toString('base64'));assert.deepEqual(Buffer.from(unbase64(base64(input))),input);
  assert.equal(sha256(input),createHash('sha256').update(input).digest('hex'));
 }
 assert.throws(()=>utf8Text([0xc0,0x80]));assert.throws(()=>unbase64('a==='));
});
test('portable DEFLATE decodes stored, fixed and dynamic streams with strict bounds',()=>{
 for(const input of [Buffer.alloc(0),Buffer.from('fab'.repeat(10000)),randomBytes(8192),Buffer.from('中文文本'.repeat(1000))]){
  for(const options of [{level:0},{strategy:constants.Z_FIXED},{level:9}]){
   const compressed=deflateRawSync(input,options);
   assert.deepEqual(Buffer.from(inflateRaw(compressed,input.length)),input);
   if(input.length)assert.throws(()=>inflateRaw(compressed,input.length-1));
   assert.throws(()=>inflateRaw(compressed,input.length+1));
  }
 }
 const xml=createNodeXmlPort(),a=parsePackage(unzipPackage(gifWorkbook(true)),xml),b=parsePackage(unzipPackage(gifWorkbook(true,true)),xml);
 assert.deepEqual(a,b);
 const bad=zip(new Map([['xl/workbook.xml',Buffer.from('valid')]]));bad[30+'xl/workbook.xml'.length]^=1;assert.throws(()=>unzipPackage(bad),/CRC/);
 assert.throws(()=>unzipPackage(Buffer.from('not a ZIP')));
});
test('portable exact signed products and half-even rounding match BigInt reference',()=>{
 const reference=(n:bigint,d:bigint)=>{const sign=n<0n?-1n:1n,a=n*sign,q=a/d,r=a%d;return Number(sign*(q+(r*2n>d||(r*2n===d&&q%2n===1n)?1n:0n)));};
 const samples=['0','1','-1','-999999999999999','9007199254740991','-9007199254740991','1000000000000000','1234567890123456'];
 for(const a of samples)for(const b of samples){
  assert.equal(exactAdd(a,b),String(BigInt(a)+BigInt(b)));assert.equal(exactSub(a,b),String(BigInt(a)-BigInt(b)));assert.equal(exactMul(a,b),String(BigInt(a)*BigInt(b)));
 }
 for(let i=-50;i<=50;i++)for(let d=1;d<=25;d++)assert.equal(roundRatio(String(i),String(d)),reference(BigInt(i),BigInt(d)));
 const n=exactMul('9007199254740991','9007199254740990');assert.equal(roundRatio(n,'9007199254740991'),9007199254740990);
});
test('wire protocol handles split UTF-8 POST and rejects ambiguous request framing',()=>{
 const body=utf8('{"note":"中文"}'),head=utf8('POST /viewer/scenes.json HTTP/1.1\r\nHost: 127.0.0.1:8888\r\nContent-Length: '+body.length+'\r\n\r\n');
 const input=Buffer.concat([Buffer.from(head),Buffer.from(body)]);let offset=0;
 const req=readHttpRequest(()=>offset<input.length?input.subarray(offset,offset+=3):null);
 assert.equal(req?.method,'POST');assert.equal(utf8Text(req!.body),'{"note":"中文"}');
 assert.throws(()=>parseHttpRequest(utf8('GET / HTTP/1.1\r\nHost: localhost\r\nHost: other\r\n\r\n')));
 const res=Buffer.from(wireResponse(json({note:'中文'})));assert.ok(res.toString().includes('Content-Length: '+Buffer.byteLength('{"note":"中文"}')));
});

test('DEFLATE range decoding and plain-array input match native reference',()=>{
 for(const input of [Buffer.alloc(0),Buffer.alloc(70000,65),randomBytes(70000),Buffer.from('abc中文'.repeat(20000))]){
  for(const options of [{level:0},{strategy:constants.Z_FIXED},{level:9}]){
   const packed=deflateRawSync(input,options),wrapped=Buffer.concat([Buffer.from([1,2,3]),packed,Buffer.from([4,5])]);
   for(const data of [wrapped,Array.from(wrapped)]){
    assert.deepEqual(Buffer.from(inflateRaw(data,input.length,3,packed.length)),input);
    assert.throws(()=>inflateRaw(data,input.length,3,0));
    assert.throws(()=>inflateRaw(data,input.length,3,data.length));
   }
  }
 }
});

test('CRC32 profile candidates match the standard baseline for empty, non-aligned and standard-vector inputs',()=>{
 const inputs=[[],[49,50,51,52,53,54,55,56,57],[1],[1,2,3,4,5,6,7],[0,255,17,34,51,68,85,102,119,136,153]];
 const records:{name:string;elapsed:number}[]=[],values:{name:string;value:number;unit:string}[]=[];
 profileCrc32Candidates(inputs,(name,elapsed)=>records.push({name,elapsed}),(name,value,unit)=>values.push({name,value,unit}));
 assert.deepEqual(records.map(x=>x.name),['zip.crc32.bench.xlsx.slicing-by-1','zip.crc32.bench.xlsx.slicing-by-4','zip.crc32.bench.xlsx.slicing-by-8','zip.crc32.bench.xlsx.unroll-by-8']);
 assert.ok(records.every(x=>x.elapsed>=0));
 assert.equal(values.find(x=>x.name==='zip.crc32.bench.xlsx.entries')?.value,inputs.length);
 assert.equal(values.find(x=>x.name==='zip.crc32.bench.xlsx.bytes')?.value,inputs.reduce((n,b)=>n+b.length,0));
 assert.equal(crc32([]),0);
 assert.equal(crc32(utf8('123456789')),0xcbf43926);
});
