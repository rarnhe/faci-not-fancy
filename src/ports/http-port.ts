import type {Bytes} from '../shared/binary.ts';
export interface HttpRequest {method:string;url:string;headers:{[name:string]:string};body:Bytes}
export interface HttpResponse {status:number;headers:{[name:string]:string};body:Bytes}
export type HttpHandler=(request:HttpRequest)=>HttpResponse;
/** Immutable embedded static resources; null reference means absent at build time. */
export interface EmbeddedBrowserResources {html:Bytes;psd:Bytes|null;octave:Bytes|null}
export interface BrowserResources {htmlPath?:string;script:string;embedded?:EmbeddedBrowserResources}
