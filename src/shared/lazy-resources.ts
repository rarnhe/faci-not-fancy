import type {BrowserResources} from '../ports/http-port.ts';
export interface EncodedBrowserResources {script:string;html:string}
/** Keep build-time Base64 unchanged until the transport consumes it. */
export function createLazyBrowserResources(encoded:EncodedBrowserResources):BrowserResources{
 return {script:'',encodedScript:encoded.script,embedded:{
  encoded:{html:encoded.html},htmlAvailable:encoded.html.length>0
 }};
}
