import type {BrowserResources} from '../ports/http-port.ts';
export interface EncodedBrowserResources {script:string;html:string;psd:string;octave:string;psdJson:string;octaveJson:string;}
/** Keep build-time Base64 unchanged until the transport consumes it. */
export function createLazyBrowserResources(encoded:EncodedBrowserResources):BrowserResources{
 return {script:'',encodedScript:encoded.script,embedded:{
  encoded:{html:encoded.html,psd:encoded.psd,octave:encoded.octave,psdJson:encoded.psdJson,octaveJson:encoded.octaveJson},
  htmlAvailable:encoded.html.length>0,psdAvailable:encoded.psd.length>0,octaveAvailable:encoded.octave.length>0,
  psdJsonAvailable:encoded.psdJson.length>0,octaveJsonAvailable:encoded.octaveJson.length>0
 }};
}
