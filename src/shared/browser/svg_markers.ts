import {dataToSvgPoint,svgPointFromClient,svgPointToData,type SvgCalibration} from '../svg_calibration.ts';
import type {ChartType,SceneMarker,SceneOverlay} from '../types.ts';

type Point={x:number;y:number};
type Layer={element:HTMLImageElement;hitImage:HTMLImageElement;color:string};
type Series=Record<ChartType,Layer>&{overlay:SceneOverlay};
const svg=<K extends keyof SVGElementTagNameMap>(tag:K)=>document.createElementNS('http://www.w3.org/2000/svg',tag);

function formatCalibrationValue(value:number) {
  const abs=Math.abs(value);
  if(abs!==0&&(abs>=1e5||abs<1e-3)) return value.toExponential(3).replace(/\.0+e/,'e');
  return Number(value.toPrecision(5)).toString();
}

// Sample only the pointer neighbourhood, separately for each visible layer.
// Distance wins, then paint order. RGB never identifies the owner.
function curvePicker(type:ChartType,entries:Map<string,Series>) {
  const radius=5,size=radius*2+1,canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const context=canvas.getContext('2d',{willReadFrequently:true});
  return (clientX:number,clientY:number)=>{
    if(!context)return null;
    let best=null,distance=radius*radius+1;
    for(const [key,entry] of [...entries].reverse()) {
      const layer=entry[type],r=layer.element.getBoundingClientRect();
      if(!r.width||!r.height)continue;
      context.clearRect(0,0,size,size);
      context.drawImage(layer.hitImage,r.left-clientX+size/2,r.top-clientY+size/2,r.width,r.height);
      const pixels=context.getImageData(0,0,size,size).data;
      for(let y=-radius;y<=radius;y++)for(let x=-radius;x<=radius;x++) {
        const d=x*x+y*y;
        if(d>=distance||pixels[((y+radius)*size+x+radius)*4+3]<16)continue;
        distance=d;
        best={key,entry,color:layer.color};
        if(!d)return best;
      }
    }
    return best;
  };
}

function makeLabel(parent:SVGGElement|SVGSVGElement,hover=false) {
  const anchor=svg('g'),label=svg('g'),box=svg('rect'),text=svg('text'),dot=svg('circle');
  anchor.classList.add(hover?'calibration-hover':'calibration-marker');
  label.classList.add('calibration-label');
  box.setAttribute('y','-21.5');
  box.setAttribute('height','21');
  box.setAttribute('rx','3');
  text.setAttribute('text-anchor','middle');
  text.setAttribute('y','-11');
  text.setAttribute('dominant-baseline','central');
  dot.setAttribute('r','3.5');
  label.append(box,text,dot);
  anchor.append(label);
  parent.append(anchor);
  function place(point:Point,data:Point,unit:string) {
    anchor.setAttribute('transform','translate('+point.x+' '+point.y+')');
    text.textContent=formatCalibrationValue(data.y)+'@'+formatCalibrationValue(data.x)+unit;
    const width=Math.ceil(text.getComputedTextLength())+11;
    box.setAttribute('x',String(-width/2));
    box.setAttribute('width',String(width));
  }
  return {anchor,place};
}

export function installMarkerOverlay(type:ChartType,cal:SvgCalibration,image:HTMLImageElement,
  entries:Map<string,Series>,onChange:()=>void) {
  const frame=document.getElementById(type+'-frame')!;
  const surface=svg('svg'),vb=cal.svg.viewBox;
  surface.classList.add('calibration-overlay');
  surface.setAttribute('viewBox',vb.join(' '));
  surface.setAttribute('preserveAspectRatio','none');
  document.getElementById(type+'-overlays')!.append(surface);
  const groups=new Map<string,SVGGElement>();
  const hover=makeLabel(surface,true);
  const hideHover=()=>{hover.anchor.style.visibility='hidden';};
  const pickCurve=curvePicker(type,entries);

  function resize(width:number,height:number) {
    surface.style.width=width+'px';
    surface.style.height=height+'px';
    // Scale anchors with the reference SVG, keeping text and dots in CSS pixels.
    surface.style.setProperty('--label-scale-x',String(vb[2]/(width||1)));
    surface.style.setProperty('--label-scale-y',String(vb[3]/(height||1)));
    hideHover();
  }

  function addMarker(key:string,entry:Series,marker:SceneMarker) {
    const point=dataToSvgPoint(cal,marker.x,marker.y);
    if(!point)return;
    let group=groups.get(key);
    if(!group) {
      group=svg('g');
      group.style.color=entry[type].color;
      groups.set(key,group);
      surface.append(group);
    }
    const label=makeLabel(group);
    label.anchor.dataset.overlayKey=key;
    label.anchor.dataset.chartKey=type;
    label.place(point,marker,cal.axes.x.unit);
    label.anchor.addEventListener('click',event=>{
      event.stopPropagation();
      const index=entry.overlay.marker.indexOf(marker);
      if(index<0)return;
      entry.overlay.marker.splice(index,1);
      label.anchor.remove();
      onChange();
    });
  }

  function sync(key:string) {
    hideHover();
    const entry=entries.get(key),group=groups.get(key);
    if(!entry) {
      group?.remove();
      groups.delete(key);
    } else if(group) {
      group.style.color=entry[type].color;
    } else {
      for(const marker of entry.overlay.marker)if(marker.type===type)addMarker(key,entry,marker);
    }
  }

  function readPoint(event:MouseEvent) {
    const point=svgPointFromClient(cal,image.getBoundingClientRect(),event.clientX,event.clientY);
    if(!point)return null;
    const data=svgPointToData(cal,point.x,point.y);
    if(!data)return null;
    const hit=pickCurve(event.clientX,event.clientY);
    return hit?{...hit,point,data}:null;
  }
  const controller=new AbortController(),options={signal:controller.signal};
  frame.addEventListener('pointermove',event=>{
    if((event.target as Element).closest('.calibration-marker'))return hideHover();
    const hit=readPoint(event);
    if(!hit)return hideHover();
    hover.anchor.style.visibility='visible';
    hover.anchor.style.color=hit.color;
    hover.place(hit.point,hit.data,cal.axes.x.unit);
  },options);
  frame.addEventListener('pointerleave',hideHover,options);
  // Chromium rounds click coordinates to integer CSS pixels. Keep the
  // matching pointer release so a log-axis value agrees with the hover text.
  let release:PointerEvent|null=null;
  frame.addEventListener('pointerup',event=>{release=event;},options);
  frame.addEventListener('click',event=>{
    if(event.button!==0)return;
    const pointer=release;
    release=null;
    const hit=readPoint(pointer&&pointer.button===0&&pointer.target===event.target&&
      Math.abs(pointer.clientX-event.clientX)<1&&Math.abs(pointer.clientY-event.clientY)<1?pointer:event);
    if(!hit)return;
    hideHover();
    const marker={type,...hit.data};
    hit.entry.overlay.marker.push(marker);
    addMarker(hit.key,hit.entry,marker);
    onChange();
  },options);
  hideHover();
  // Reference metadata can arrive after the user has restored a scene.
  for(const key of entries.keys())sync(key);
  return {resize,sync,dispose(){controller.abort();surface.remove();}};
}
