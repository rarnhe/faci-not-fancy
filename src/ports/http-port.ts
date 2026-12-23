import type {Bytes,ByteView} from '../shared/binary.ts';
export interface HttpRequest {method:string;url:string;headers:{[name:string]:string};body:Bytes}
export type Payload = {kind:'bytes';data:ByteView}|{kind:'base64';data:string}|{kind:'text';data:string};
export interface HttpResponse {status:number;headers:{[name:string]:string};body:Payload}
export type HttpHandler=(request:HttpRequest)=>HttpResponse;
/** Embedded resources may be supplied eagerly (Node/tests) or through memoized lazy loaders (native hosts). */
export interface EmbeddedBrowserResources {
 encoded?:{html:string};
 html?:Bytes|null;
 htmlAvailable?:boolean;
 loadHtml?:()=>Bytes;
}
export interface BrowserResources {
 encodedScript?:string;
 htmlPath?:string;script:string;loadScript?:()=>string;embedded?:EmbeddedBrowserResources;
}
