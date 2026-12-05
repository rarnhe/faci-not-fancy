import type {Bytes} from '../shared/binary.ts';
export interface HttpRequest {method:string;url:string;headers:{[name:string]:string};body:Bytes}
export interface HttpResponse {status:number;headers:{[name:string]:string};body:Bytes}
export type HttpHandler=(request:HttpRequest)=>HttpResponse;
export interface BrowserResources {htmlPath?:string;script:string}
