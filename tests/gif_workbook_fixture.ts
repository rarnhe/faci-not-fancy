import {deflateRawSync} from 'node:zlib';
// Minimal ZIP writer for deterministic synthetic XLSX fixtures; no test-only dependency.
function crc32(bytes:Buffer){
 let crc=0xffffffff;
 for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 return (crc^0xffffffff)>>>0;
}
export function zip(parts:Map<string,Buffer>,compress=false){
 const local:Buffer[]=[],central:Buffer[]=[];let offset=0;
 for(const [path,bytes] of parts){
  const name=Buffer.from(path),crc=crc32(bytes),h=Buffer.alloc(30),c=Buffer.alloc(46),packed=compress?deflateRawSync(bytes):bytes,method=compress?8:0;
  h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(method,8);h.writeUInt32LE(crc,14);h.writeUInt32LE(packed.length,18);h.writeUInt32LE(bytes.length,22);h.writeUInt16LE(name.length,26);
  c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(method,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(packed.length,20);c.writeUInt32LE(bytes.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
  local.push(h,name,packed);central.push(c,name);offset+=h.length+name.length+packed.length;
 }
 const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(parts.size,8);end.writeUInt16LE(parts.size,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...local,directory,end]);
}
// 2x2 red/green GIF, 240ms then 360ms; one loops, one has no repeat extension.
export const loopingGif=Buffer.from('R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQIGAAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQIJAAAACwAAAAAAgACAIEA/wAAAAAAAAAAAAAIBgABCAQQEAA7','base64');
export const onceGif=Buffer.from('R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH5BAgYAAAALAAAAAACAAIAAAgGAAEIBBAQACH5BAgkAAAALAAAAAACAAIAgQD/AAAAAAAAAAAAAAgGAAEIBBAQADs=','base64');
export function gifWorkbook(withNotesShapes=false,compress=false){
 const p=new Map<string,Buffer>(),add=(k:string,s:string)=>p.set(k,Buffer.from(s));
 const ns='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const rel=(id:string,type:string,target:string)=>'<Relationship Id="'+id+'" Type="'+ns+'/'+type+'" Target="'+target+'"/>';
 const rels=(s:string)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+s+'</Relationships>';
 add('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+[1,2].map(i=>'<Override PartName="/xl/worksheets/sheet'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/drawings/drawing'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>').join('')+'</Types>');
 add('_rels/.rels',rels(rel('book','officeDocument','xl/workbook.xml')));
 add('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="'+ns+'"><sheets><sheet name="Fab" sheetId="1" r:id="a"/><sheet name="Subfab" sheetId="2" r:id="b"/></sheets></workbook>');
 add('xl/_rels/workbook.xml.rels',rels(rel('a','worksheet','worksheets/sheet1.xml')+rel('b','worksheet','worksheets/sheet2.xml')));
 for(let i=1;i<=2;i++){
  add('xl/worksheets/sheet'+i+'.xml','<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="'+ns+'"><sheetFormatPr defaultRowHeight="15"/><sheetData/><drawing r:id="d"/></worksheet>');
  add('xl/worksheets/_rels/sheet'+i+'.xml.rels',rels(rel('d','drawing','../drawings/drawing'+i+'.xml')));
  const mark=(tag:string,row:number)=>'<xdr:'+tag+'><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>'+row+'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:'+tag+'>';
  const pic='<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="background"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="im"/></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="7620000" cy="3810000"/></a:xfrm></xdr:spPr></xdr:pic>';
  const shape=(id:number,name:string,kind:string,x:number,y:number,w:number,h:number,visible:string,descr:string)=>{
   const markY=(tag:string,v:number)=>'<xdr:'+tag+'><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>'+Math.floor(v/190500)+'</xdr:row><xdr:rowOff>'+v%190500+'</xdr:rowOff></xdr:'+tag+'>';
   return '<xdr:twoCellAnchor>'+markY('from',y)+markY('to',y+h)+'<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="'+id+'" name="'+name+'" descr="'+descr+'"/><xdr:cNvSpPr'+(kind==='textbox'?' txBox="1"':'')+'/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm><a:prstGeom prst="'+(kind==='textbox'?'rect':kind)+'"/><a:noFill/><a:ln><a:noFill/></a:ln></xdr:spPr><xdr:txBody><a:bodyPr/><a:p><a:r><a:t>'+visible+'</a:t></a:r></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor>';
  };
  const extra=withNotesShapes?shape(2,'Textbox','textbox',1000000,500000,5000000,2800000,i===1?'Z_MACHINE':'A_MACHINE','')+shape(3,'Ellipse','ellipse',2000000,1500000,500000,500000,'P1','20261204000000 OLD_ALT_MUST_NOT_IMPORT'):'';
  add('xl/drawings/drawing'+i+'.xml','<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="'+ns+'"><xdr:twoCellAnchor>'+mark('from',0)+mark('to',20)+pic+'<xdr:clientData/></xdr:twoCellAnchor>'+extra+'</xdr:wsDr>');
  add('xl/drawings/_rels/drawing'+i+'.xml.rels',rels(rel('im','image','../media/image'+i+'.gif')));
 }
 p.set('xl/media/image1.gif',loopingGif);p.set('xl/media/image2.gif',onceGif);return zip(p,compress);
}
