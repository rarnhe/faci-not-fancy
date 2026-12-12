import type {Bytes,ByteView} from '../shared/binary.ts';
export interface HttpRequest {method:string;url:string;headers:{[name:string]:string};body:Bytes}
export type Payload = {kind:'bytes';data:ByteView}|{kind:'base64';data:string}|{kind:'text';data:string};
export interface HttpResponse {status:number;headers:{[name:string]:string};body:Payload}
export type HttpHandler=(request:HttpRequest)=>HttpResponse;
/** Embedded resources may be supplied eagerly (Node/tests) or through memoized lazy loaders (native hosts). */
export interface EmbeddedBrowserResources {
 encoded?:{html:string;psd:string;octave:string;psdJson:string;octaveJson:string};
 html?:Bytes|null;psd?:Bytes|null;octave?:Bytes|null;psdJson?:Bytes|null;octaveJson?:Bytes|null;
 htmlAvailable?:boolean;psdAvailable?:boolean;octaveAvailable?:boolean;psdJsonAvailable?:boolean;octaveJsonAvailable?:boolean;
 loadHtml?:()=>Bytes;loadPsd?:()=>Bytes|null;loadOctave?:()=>Bytes|null;loadPsdJson?:()=>Bytes|null;loadOctaveJson?:()=>Bytes|null;
}
export interface BrowserResources {
 encodedScript?:string;
 htmlPath?:string;script:string;loadScript?:()=>string;embedded?:EmbeddedBrowserResources;
}
