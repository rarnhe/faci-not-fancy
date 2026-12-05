import {CanvasTexture,LinearFilter} from 'three';
import {parseGIF,decompressFrame} from 'gifuct-js';

type ParsedGif=ReturnType<typeof parseGIF>;
type SourceFrame=Extract<ParsedGif['frames'][number],{image:unknown}>;
type DecodedFrame=ReturnType<typeof decompressFrame>;
const MAX_PIXELS=16*1024*1024;
const MAX_FRAMES=2000;
const players=new Set<GifTexturePlayer>();

/** NETSCAPE repeat count is additional plays; 0 means infinite. */
function repeatCount(gif:ParsedGif):number {
 for(const f of gif.frames){
  if(!('application' in f))continue;
  const a=f.application;
  if(!['NETSCAPE2.0','ANIMEXTS1.0'].includes(a.id))continue;
  const b=a.blocks;
  if(b.length>=3&&b[0]===1){
   const n=b[1]|b[2]<<8;
   return n===0?Infinity:n;
  }
 }
 return 0;
}
function delayMs(frame:DecodedFrame){
 const delay=frame.delay;
 return Number.isFinite(delay)&&delay>0?Math.max(20,delay):100;
}
function checkSize(w:number,h:number){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||w>4096||h>4096||w*h>MAX_PIXELS)
  throw Error('GIF dimensions exceed CAD texture limit');
}

class GifTexturePlayer {
 readonly texture:CanvasTexture;
 private readonly canvas:HTMLCanvasElement;
 private readonly ctx:CanvasRenderingContext2D;
 private readonly patch:HTMLCanvasElement;
 private readonly patchCtx:CanvasRenderingContext2D;
 private readonly frames:SourceFrame[];
 private readonly gif:ParsedGif;
 private readonly repeats:number;
 private completedRepeats=0;
 private frameIndex=0;
 private previous:DecodedFrame|null=null;
 private saved:ImageData|null=null;
 private nextAt:number|null=null;
 private stopped=false;

 constructor(gif:ParsedGif){
  this.gif=gif;
  const {width,height}=gif.lsd;
  checkSize(width,height);
  this.frames=gif.frames.filter((f):f is SourceFrame=>'image' in f);
  if(!this.frames.length||this.frames.length>MAX_FRAMES)throw Error('GIF frame count exceeds CAD texture limit');
  for(const f of this.frames){
   const d=f.image.descriptor;
   checkSize(d.width,d.height);
   if(d.left<0||d.top<0||d.left+d.width>width||d.top+d.height>height)
    throw Error('GIF frame exceeds logical screen');
  }
  this.repeats=repeatCount(gif);
  this.canvas=document.createElement('canvas');this.canvas.width=width;this.canvas.height=height;
  this.patch=document.createElement('canvas');
  const ctx=this.canvas.getContext('2d',{willReadFrequently:true}),patchCtx=this.patch.getContext('2d');
  if(!ctx||!patchCtx)throw Error('Canvas 2D unavailable');
  this.ctx=ctx;this.patchCtx=patchCtx;
  this.texture=new CanvasTexture(this.canvas);
  this.texture.generateMipmaps=false;this.texture.minFilter=LinearFilter;
  this.texture.addEventListener('dispose',()=>this.stop());
  try{this.paint(0,true);}catch(e){this.texture.dispose();throw e;}
  if(this.frames.length>1)players.add(this);
 }

 private background(x:number,y:number,w:number,h:number,frame:DecodedFrame){
  this.ctx.clearRect(x,y,w,h);
  // Transparent GIFs use a transparent canvas; opaque frames restore
  // the logical screen background color on disposal method 2.
  const rgb=this.gif.gct?.[this.gif.lsd.backgroundColorIndex];
  if(frame.transparentIndex===undefined&&rgb){
   this.ctx.fillStyle='rgb('+rgb.join(',')+')';
   this.ctx.fillRect(x,y,w,h);
  }
 }
 private paint(index:number,reset=false){
  const frame=decompressFrame(this.frames[index],this.gif.gct,true);
  const {left,top,width,height}=frame.dims;
  if(reset){
   this.background(0,0,this.canvas.width,this.canvas.height,frame);
   this.saved=null;
  }else if(this.previous){
   const d=this.previous.dims;
   if(this.previous.disposalType===2)this.background(d.left,d.top,d.width,d.height,this.previous);
   else if(this.previous.disposalType===3&&this.saved)this.ctx.putImageData(this.saved,d.left,d.top);
  }
  // Save only the affected rectangle, not the full logical screen.
  this.saved=frame.disposalType===3?this.ctx.getImageData(left,top,width,height):null;
  if(this.patch.width!==width)this.patch.width=width;
  if(this.patch.height!==height)this.patch.height=height;
  const pixels=new Uint8ClampedArray(frame.patch);
  this.patchCtx.putImageData(new ImageData(pixels,width,height),0,0);
  // Source-over is essential: transparent patch pixels must not erase
  // previous frames. putImageData is used only on the separate patch.
  this.ctx.drawImage(this.patch,left,top);
  this.previous=frame;
  this.frameIndex=index;
  this.texture.needsUpdate=true;
 }
 advance(now:number){
  if(this.stopped||!this.previous)return;
  if(this.nextAt===null){this.nextAt=now+delayMs(this.previous);return;}
  if(now<this.nextAt)return;
  const next=this.frameIndex+1;
  if(next>=this.frames.length){
   if(this.completedRepeats>=this.repeats){this.stop();return;}
   this.completedRepeats++;
   this.paint(0,true);
  }else this.paint(next);
  // Avoid a burst of frame decompressions after a background tab resumes.
  this.nextAt=now+delayMs(this.previous);
 }
 stop(){this.stopped=true;players.delete(this);this.saved=null;this.previous=null;}
}

/** Decode one original XLSX GIF. Keep only current and previous patch data. */
export async function loadGifTexture(url:string):Promise<CanvasTexture>{
 const res=await fetch(url,{cache:'no-store'});
 if(!res.ok)throw Error('GIF HTTP '+res.status);
 const bytes=await res.arrayBuffer();
 if(bytes.byteLength>64*1024*1024)throw Error('GIF exceeds 64 MiB');
 // Check logical dimensions before parsing frame descriptors.
 if(bytes.byteLength<13)throw Error('Invalid GIF header');
 const v=new DataView(bytes);
 if(v.getUint32(0,false)!==0x47494638)throw Error('Invalid GIF signature');
 checkSize(v.getUint16(6,true),v.getUint16(8,true));
 return new GifTexturePlayer(parseGIF(bytes)).texture;
}

export function updateGifTextures(now:number){
 for(const p of players){
  try{p.advance(now);}
  catch(error){p.stop();console.warn('GIF playback stopped:',error);}
 }
}
