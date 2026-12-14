import type {PageLifecycle} from './lifecycle.ts';
import {CadState,extname} from './cad_service.ts';
import {catalog,validName,csvFilesForKey} from './cad_svg_catalog.ts';
import {sceneResponse,Conflict} from './scene_store.ts';
import {annotateCatalog,refreshNotesSafely} from './notes_service.ts';
import {utf8Text,type Bytes,type ByteView} from '../shared/binary.ts';
import type {FilePort} from '../ports/file-port.ts';
import type {XmlPort} from '../ports/xml-port.ts';
import type {HttpRequest,HttpResponse,BrowserResources,Payload} from '../ports/http-port.ts';
import type {StartupDiagnostics} from '../shared/performance.ts';

function response(status:number,type:string,body:ByteView|Payload,extra:{[key:string]:string}={}):HttpResponse{
 return {status,headers:{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',...extra},body:'kind' in body?body:{kind:'bytes',data:body}};
}
export const json=(value:unknown,status=200)=>response(status,'application/json; charset=utf-8',{kind:'text',data:JSON.stringify(value)});
function text(value:string,type:string){return response(200,type,{kind:'text',data:value});}
function asset(fs:FilePort,root:string,parts:string[]){
 if(parts.length<1||parts.length>2||!parts.every(validName))throw Error('invalid asset path');
 if(!/\.(svg|csv|json)$/i.test(parts[parts.length-1]))throw Error('private asset');
 if(fs.stat(root)!=='directory')throw Error('invalid asset root');
 let p=root;for(let i=0;i<parts.length;i++){p=fs.join(p,parts[i]);if(fs.stat(p)!==(i===parts.length-1?'file':'directory'))throw Error('invalid asset');}
 return p;
}
function queryValue(query:string,key:string){for(const pair of query.split('&')){const i=pair.indexOf('=');if(i>=0&&decodeURIComponent(pair.slice(0,i))===key)return decodeURIComponent(pair.slice(i+1).replace(/\+/g,' '));}return '';}
export function createCoreApplication(root:string,fs:FilePort,xml:XmlPort,resources:BrowserResources,lifecycle?:PageLifecycle,diagnostics?:StartupDiagnostics){
 const state=new CadState(root,fs,xml,resources.embedded,diagnostics);state.refresh(true);
 if(diagnostics)diagnostics.measure('notes.sync',()=>refreshNotesSafely(state));else refreshNotesSafely(state);
 let lastNotesScan=Date.now();
 const refresh=()=>{state.refresh();if(!state.warning&&Date.now()-lastNotesScan>=5000){lastNotesScan=Date.now();refreshNotesSafely(state);}};
 const handle=(req:HttpRequest):HttpResponse=>{
  try{
   if(!req.headers.host||!/^((127\.0\.0\.1|localhost)(:\d+)?|\[::1\](:\d+)?)$/i.test(req.headers.host))return json({error:'invalid host'},403);
   const mark=req.url.indexOf('?'),p=mark<0?req.url:req.url.slice(0,mark),q=mark<0?'':req.url.slice(mark+1),method=req.method;
   if(p.charAt(0)!=='/'||p.indexOf('//')===0||p.indexOf('#')>=0)return json({error:'invalid request target'},400);
   if(method!=='GET'&&!(method==='POST'&&(p==='/viewer/scenes.json'||p==='/viewer/page-lifecycle'||p==='/viewer/performance')))return json({error:'method not allowed'},405);
   if(p==='/viewer/performance'){
    if(method!=='POST')return json({error:'method not allowed'},405);
    if(!diagnostics?.isProfiling())return json({error:'profiling disabled'},404);
    if(req.headers.origin!=='http://'+req.headers.host)return json({error:'cross origin'},403);
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return json({error:'JSON required'},415);
    if(req.body.length>1024)return json({error:'performance body too large'},400);
    const input=JSON.parse(utf8Text(req.body));
    if(!input||typeof input!=='object')return json({error:'invalid performance data'},400);
    for(const name of ['first_webgl_frame','cad_viewer_download','navigation_response']){
     const value=(input as Record<string,unknown>)[name];
     if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>600000)return json({error:'invalid performance metric'},400);
    }
    for(const name of ['first_webgl_frame','cad_viewer_download','navigation_response']){
     diagnostics.recordDeferred('browser.'+name,Math.round((input as Record<string,number>)[name]));
    }
    return json({ok:true});
   }
   if(p==='/viewer/page-lifecycle'){
    if(method!=='POST')return json({error:'method not allowed'},405);
    if(req.headers.origin!=='http://'+req.headers.host)return json({error:'cross origin'},403);
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return json({error:'JSON required'},415);
    if(req.body.length>2048)return json({error:'lifecycle body too large'},400);
    const value=JSON.parse(utf8Text(req.body));
    if(lifecycle&&!lifecycle.receive(value))return json({error:'invalid lifecycle event'},400);
    return json({ok:true});
   }
   if(p==='/')return response(302,'text/plain',{kind:'text',data:''},{Location:'/viewer/index.html'});
   if(p==='/viewer/index.html'){
    if(resources.embedded){
     const embedded=resources.embedded,available=embedded.htmlAvailable===undefined?(embedded.html!==null&&embedded.html!==undefined):embedded.htmlAvailable;
     if(!available)return json({error:'embedded HTML unavailable'},404);
     if(embedded.encoded)return response(200,'text/html; charset=utf-8',{kind:'base64',data:embedded.encoded.html});
     const data=embedded.loadHtml?embedded.loadHtml():embedded.html;
     return data===null||data===undefined?json({error:'embedded HTML unavailable'},404):response(200,'text/html; charset=utf-8',data);
    }
    const path=resources.htmlPath||fs.join(root,'index.html');
    return response(200,'text/html; charset=utf-8',fs.readBytes(path,2*1024*1024));
   }
   if(p==='/viewer/cad_viewer.js'){
    if(resources.encodedScript!==undefined)return response(200,'text/javascript; charset=utf-8',{kind:'base64',data:resources.encodedScript});
    const script=resources.loadScript?resources.loadScript():resources.script;
    return script===undefined?json({error:'browser script unavailable'},404):text(script,'text/javascript; charset=utf-8');
   }
   if(p==='/viewer/cad-layout.json'||p==='/viewer/workbook-status.json'){refresh();return json(p==='/viewer/cad-layout.json'?state.getManifest():{content_revision:state.revision,reload_warning:state.warning});}
   const img=p.match(/^\/viewer\/cad-image\/(\d+)\/(\d+)$/);
   if(img){const v=state.image(Number(img[1]),Number(img[2]));return response(200,v.type,v.bytes);}
   const cat=p.match(/^\/viewer\/cad-svg-catalog\/(\d+)\/(\d+)$/);
   if(cat){state.refresh();const gen=req.headers['x-cad-generation'];if(gen!==undefined&&gen!==String(state.generation))return json({error:'workbook updated'},409);return json(annotateCatalog(state,catalog(root,state.sheets,Number(cat[1]),Number(cat[2]),fs)));}
   if(p==='/viewer/csv-files'){state.refresh();return json({files:csvFilesForKey(root,state.sheets,queryValue(q,'key'),fs)});}
   if(p==='/viewer/scenes.json'){
    let payload:unknown;
    if(method==='POST'){
     if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return json({error:'JSON required'},415);
     const origin=req.headers.origin;if(origin&&origin!=='http://'+req.headers.host)return json({error:'cross origin'},403);
     if(req.body.length>2*1024*1024)return json({error:'body too large'},400);
     payload=JSON.parse(utf8Text(req.body));
    }
    state.refresh();
    return json(sceneResponse(state,payload));
   }
   if(p.indexOf('/viewer/assets/')===0){
    const parts=p.slice('/viewer/assets/'.length).split('/').map(decodeURIComponent);
    const svgHeaders={'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox"};
    if(resources.embedded&&parts.length===1){
     const name=parts[0].toLowerCase(),isPsd=name==='psd_base.svg'||name==='psd_base.json',isOctave=name==='1-3-octave_base.svg'||name==='1-3-octave_base.json';
     if(isPsd||isOctave){
      const isJson=name.endsWith('.json'),embedded=resources.embedded;
      const available=isPsd
       ?(isJson?(embedded.psdJsonAvailable??(embedded.psdJson!==null&&embedded.psdJson!==undefined)):(embedded.psdAvailable??(embedded.psd!==null&&embedded.psd!==undefined)))
       :(isJson?(embedded.octaveJsonAvailable??(embedded.octaveJson!==null&&embedded.octaveJson!==undefined)):(embedded.octaveAvailable??(embedded.octave!==null&&embedded.octave!==undefined)));
      if(!available)return json({error:'reference unavailable at build time'},404);
      if(embedded.encoded){
       const data=isPsd?(isJson?embedded.encoded.psdJson:embedded.encoded.psd):(isJson?embedded.encoded.octaveJson:embedded.encoded.octave);
       return response(200,isJson?'application/json; charset=utf-8':'image/svg+xml',{kind:'base64',data},isJson?{}:svgHeaders);
      }
      const data=isPsd
       ?(isJson?(embedded.loadPsdJson?embedded.loadPsdJson():embedded.psdJson):(embedded.loadPsd?embedded.loadPsd():embedded.psd))
       :(isJson?(embedded.loadOctaveJson?embedded.loadOctaveJson():embedded.octaveJson):(embedded.loadOctave?embedded.loadOctave():embedded.octave));
      return data===null||data===undefined?json({error:'reference unavailable at build time'},404):response(200,isJson?'application/json; charset=utf-8':'image/svg+xml',data,isJson?{}:svgHeaders);
     }
    }
    const f=asset(fs,root,parts),svg=extname(f).toLowerCase()==='.svg';
    return response(200,svg?'image/svg+xml':'text/csv; charset=utf-8',fs.readBytes(f,128*1024*1024),svg?svgHeaders:{});
   }
   return json({error:'not found'},404);
  }catch(e){
   const conflict=e instanceof Conflict||(e as {name?:string})?.name==='Conflict';
   const badRequest=req.method==='POST'||req.url.split('?')[0]==='/viewer/scenes.json';
   return json({error:String(e)},conflict?409:badRequest?400:404);
  }
 };
 return {state,handle};
}
