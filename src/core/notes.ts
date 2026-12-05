import type {FilePort} from '../ports/file-port.ts';
export interface NoteKey {folder:string;timestamp:string}
export interface NoteRow extends NoteKey {note:string}
const LEGACY_NOTE_HEADER=['文本框','时间','备注'];
// No Node, DOM, Map, Set, JSON or modern array methods: also runs in WSH.
export function validTimestamp(s:string):boolean{
 if(!/^\d{14}$/.test(s))return false;
 const y=Number(s.slice(0,4)),m=Number(s.slice(4,6)),d=Number(s.slice(6,8)),h=Number(s.slice(8,10)),min=Number(s.slice(10,12)),sec=Number(s.slice(12,14));
 const leap=y%4===0&&(y%100!==0||y%400===0);
 const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
 return y>0&&m>=1&&m<=12&&d>=1&&d<=days[m-1]&&h<24&&min<60&&sec<60;
}
function validKey(k:NoteKey){
 return !!k.folder&&!(/[\\\/:\x00-\x1f]/.test(k.folder))&&k.folder!=='.'&&k.folder!=='..'&&validTimestamp(k.timestamp);
}
function id(k:NoteKey){return '$'+k.folder.length+':'+k.folder+k.timestamp;}
function cmp(a:string,b:string){return a<b?-1:a>b?1:0;}
export function notesPath(workbook:string){if(!/\.xlsx$/i.test(workbook))throw Error('Expected XLSX');return workbook.replace(/\.xlsx$/i,'.csv');}

/** Strict RFC 4180 fields; accept UTF-8 BOM, CRLF/LF, multiline and doubled quotes. */
function parseFields(raw:string):string[][]{
 if(raw.charCodeAt(0)===0xfeff)raw=raw.slice(1);
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false;
 const pushField=()=>{row.push(field);field='';closed=false;};
 const pushRow=()=>{pushField();rows.push(row);row=[];};
 for(let i=0;i<raw.length;i++){
  const ch=raw.charAt(i);
  if(quoted){
   if(ch==='"'){if(raw.charAt(i+1)==='"'){field+='"';i++;}else{quoted=false;closed=true;}}
   else field+=ch;
  }else if(ch===',')pushField();
  else if(ch==='\r'||ch==='\n'){if(ch==='\r'&&raw.charAt(i+1)==='\n')i++;pushRow();}
  else if(ch==='"'){if(field||closed)throw Error('Invalid CSV quote');quoted=true;}
  else{if(closed)throw Error('Invalid CSV after closing quote');field+=ch;}
 }
 if(quoted)throw Error('Unterminated CSV quote');
 if(field||closed||row.length)pushRow();
 return rows;
}
function hasLegacyHeader(fields:string[][]){return fields.length>0&&fields[0].length===3&&fields[0].join(',')===LEGACY_NOTE_HEADER.join(',');}
function parseRows(fields:string[][]):NoteRow[]{
 const out:NoteRow[]=[];const seen:{[key:string]:boolean}={};
 if(hasLegacyHeader(fields))fields=fields.slice(1);
 for(let i=0;i<fields.length;i++){
  const f=fields[i];if(f.length===1&&!f[0])continue;
  if(f.length!==3)throw Error('Notes CSV must contain exactly three columns');
  const r={folder:f[0],timestamp:f[1],note:f[2]};
  if(!validKey(r))throw Error('Invalid notes CSV key at row '+(i+1));
  if(seen[id(r)])throw Error('Duplicate notes CSV key: '+r.folder+' '+r.timestamp);
  seen[id(r)]=true;out.push(r);
 }
 return out;
}
export function parseNotes(raw:string):NoteRow[]{return parseRows(parseFields(raw));}
function field(s:string){return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}
export function serializeNotes(rows:NoteRow[]):string{
 const sorted=rows.slice().sort((a,b)=>cmp(a.folder,b.folder)||cmp(a.timestamp,b.timestamp));
 let out='\uFEFF';
 for(let i=0;i<sorted.length;i++){const r=sorted[i];out+=field(r.folder)+','+r.timestamp+','+field(r.note)+'\r\n';}
 return out;
}
export function mergeNotes(existing:NoteRow[],keys:NoteKey[]):NoteRow[]{
 const rows=existing.slice(),seen:{[key:string]:boolean}={};
 for(let i=0;i<rows.length;i++)seen[id(rows[i])]=true;
 for(let i=0;i<keys.length;i++){
  const k=keys[i];if(!validKey(k))throw Error('Invalid discovered key');
  if(!seen[id(k)]){seen[id(k)]=true;rows.push({folder:k.folder,timestamp:k.timestamp,note:''});}
 }
 return rows.sort((a,b)=>cmp(a.folder,b.folder)||cmp(a.timestamp,b.timestamp));
}
/** No key deletion or legacy ALT import; remove old headers once, otherwise write only newly discovered keys. */
export function syncNotes(fs:FilePort,path:string,keys:NoteKey[]):NoteRow[]{
 const kind=fs.stat(path);
 if(kind!=='missing'&&kind!=='file')throw Error('Invalid notes CSV path: '+path);
 const raw=kind==='missing'?null:fs.readText(path);
 const fields=raw===null?[]:parseFields(raw),legacy=hasLegacyHeader(fields);
 const old=parseRows(fields),rows=mergeNotes(old,keys);
 if(rows.length!==old.length||legacy)fs.replaceText(path,serializeNotes(rows),raw);
 return rows;
}
export function notesFor(rows:NoteRow[],folder:string,dates:string[]):{[date:string]:string}{
 const out:{[date:string]:string}={};
 for(let i=0;i<rows.length;i++){
  const r=rows[i];if(r.folder!==folder||!r.note)continue;
  for(let j=0;j<dates.length;j++)if(dates[j]===r.timestamp)out[r.timestamp]=r.note;
 }
 return out;
}
