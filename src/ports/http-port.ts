import type {Bytes} from '../shared/binary.ts';
export interface HttpRequest {method:string;url:string;headers:{[name:string]:string};body:Bytes}
export interface HttpResponse {status:number;headers:{[name:string]:string};body:Bytes}
export type HttpHandler=(request:HttpRequest)=>HttpResponse;
/** Embedded resources may be supplied eagerly (Node/tests) or through memoized lazy loaders (native hosts). */
export interface EmbeddedBrowserResources {
 html?:Bytes|null;psd?:Bytes|null;octave?:Bytes|null;
 htmlAvailable?:boolean;psdAvailable?:boolean;octaveAvailable?:boolean;
 loadHtml?:()=>Bytes;loadPsd?:()=>Bytes|null;loadOctave?:()=>Bytes|null;
}
export interface BrowserResources {
 htmlPath?:string;script?:string;loadScript?:()=>string;embedded?:EmbeddedBrowserResources;
}
