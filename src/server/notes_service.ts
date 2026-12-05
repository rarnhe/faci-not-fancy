import {catalog} from './cad_svg_catalog.ts';
import type {CadState} from './cad_service.ts';
import type {Catalog} from '../shared/types.ts';
import type {FilePort} from '../ports/file-port.ts';
import {createNodeFilePort} from '../adapters/node-fs.ts';
import {notesFor,notesPath,syncNotes,type NoteKey,type NoteRow} from '../core/notes.ts';
export function validKeys(c:Catalog):NoteKey[]{
 return c.dates.filter(d=>['X','Y','Z'].some(a=>!!c.pairs[d]?.[a as 'X'|'Y'|'Z'])).map(timestamp=>({folder:c.folder,timestamp}));
}
export function discoverNotes(state:CadState,fs:FilePort=createNodeFilePort()):NoteKey[]{
 const keys:NoteKey[]=[];
 // One directory listing per machine per full scan, even with many ellipses.
 const listings=new Map<string,ReturnType<FilePort['listEntries']>>();
 const scanPort:FilePort={...fs,listEntries(path){let entries=listings.get(path);if(!entries){entries=fs.listEntries(path);listings.set(path,entries);}return entries;}};
 for(let i=0;i<state.sheets.length;i++)for(let j=0;j<state.sheets[i].objects.length;j++){
  if(state.sheets[i].objects[j].shape_kind==='ellipse')keys.push(...validKeys(catalog(state.root,state.sheets,i,j,scanPort)));
 }
 return keys;
}
export function syncWorkspaceNotes(state:CadState,keys:NoteKey[]=discoverNotes(state),fs:FilePort=createNodeFilePort()):NoteRow[]{
 return state.workbook?syncNotes(fs,notesPath(state.workbook),keys):[];
}
export function annotateCatalog(state:CadState,c:Catalog):Catalog{
 try{
  const keys=validKeys(c);
  c.time_descriptions=notesFor(syncWorkspaceNotes(state,keys),c.folder,keys.map(k=>k.timestamp));
 }catch(e){console.warn('Notes CSV not updated:',String(e));}
 return c;
}
export function refreshNotesSafely(state:CadState){
 if(state.warning)return;
 try{syncWorkspaceNotes(state);}catch(e){console.warn('Notes CSV not updated:',String(e));}
}
