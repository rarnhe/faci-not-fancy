/** Portable text/filesystem boundary, including classic WSH JScript. */
import type {Bytes} from '../shared/binary.ts';
export type EntryKind='file'|'directory'|'symlink'|'other'|'missing';
export interface FileEntry {name:string;kind:EntryKind}
export interface FilePort {
 join(parent:string,name:string):string;
 stat(path:string):EntryKind;
 listEntries(path:string):FileEntry[];
 readText(path:string):string;
 readBytes(path:string,maxBytes:number):Bytes;
 signature(path:string):string;
 newId():string;
 /** Replace only if current content matches the observed content; null means missing. */
 replaceText(path:string,content:string,expected:string|null):void;
}
