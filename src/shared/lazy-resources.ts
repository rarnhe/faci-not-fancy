import type {Bytes} from './binary.ts';
import type {BrowserResources} from '../ports/http-port.ts';
export type LazyMeasure=(name:string,work:()=>any)=>any;
export interface EncodedBrowserResources {script:string;html:string;psd:string;octave:string;}
function memoized<T>(name:string,load:()=>T,measure?:LazyMeasure):()=>T{
 let ready=false,value:T;
 return ()=>{
  if(!ready){
   const next=measure?measure(name,load):load();
   value=next;ready=true;
  }
  return value;
 };
}
/** Native hosts keep the embedded Base64 payloads untouched until their HTTP route is first requested. */
export function createLazyBrowserResources(
 encoded:EncodedBrowserResources,
 decodeBase64:(value:string)=>Bytes,
 decodeText:(value:Bytes)=>string,
 measure?:LazyMeasure
):BrowserResources{
 const loadScript=memoized('resource.browser_js.decode',()=>decodeText(decodeBase64(encoded.script)),measure);
 const loadHtml=memoized('resource.html.decode',()=>decodeBase64(encoded.html),measure);
 const psdAvailable=encoded.psd.length>0,octaveAvailable=encoded.octave.length>0;
 const loadPsd=memoized<Bytes|null>('resource.psd_svg.decode',()=>psdAvailable?decodeBase64(encoded.psd):null,measure);
 const loadOctave=memoized<Bytes|null>('resource.octave_svg.decode',()=>octaveAvailable?decodeBase64(encoded.octave):null,measure);
 return {script:'',loadScript,embedded:{
  htmlAvailable:encoded.html.length>0,psdAvailable,octaveAvailable,
  loadHtml,loadPsd,loadOctave
 }};
}
