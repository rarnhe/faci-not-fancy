export interface SvgCalibration {
 svg:{width:number;height:number;viewBox:[number,number,number,number]};
 plot:{x1:number;x2:number;y1:number;y2:number};
 axes:{x:{type:'linear'|'log';min:number;max:number;unit:string};y:{type:'linear'|'log';min:number;max:number;unit:string}};
}
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export function parseSvgCalibration(value:unknown):SvgCalibration {
 const v=value as any;
 if(!v||typeof v!=='object'||!v.svg||!v.plot||!v.axes) throw new TypeError('Invalid SVG calibration object');
 const svg=v.svg,plot=v.plot,axes=v.axes;
 if(!finite(svg.width)||svg.width<=0||!finite(svg.height)||svg.height<=0||
    !Array.isArray(svg.viewBox)||svg.viewBox.length!==4||!svg.viewBox.every(finite)||
    svg.viewBox[2]<=0||svg.viewBox[3]<=0) throw new TypeError('Invalid SVG dimensions or viewBox');
 if(!['x1','x2','y1','y2'].every(k=>finite(plot[k]))||plot.x2<=plot.x1||plot.y2<=plot.y1) throw new TypeError('Invalid SVG plot rectangle');
 const axis=(a:any,name:string)=>{
  if(!a||!['linear','log'].includes(a.type)||!finite(a.min)||!finite(a.max)||a.max<=a.min||
     (a.type==='log'&&(a.min<=0||a.max<=0))||typeof a.unit!=='string') throw new TypeError('Invalid '+name+' axis calibration');
  return {type:a.type,min:a.min,max:a.max,unit:a.unit};
 };
 return {svg:{width:svg.width,height:svg.height,viewBox:[...svg.viewBox] as [number,number,number,number]},
  plot:{x1:plot.x1,x2:plot.x2,y1:plot.y1,y2:plot.y2},
  axes:{x:axis(axes.x,'X'),y:axis(axes.y,'Y')}};
}
export function svgPointFromClient(cal:SvgCalibration,rect:{left:number;top:number;width:number;height:number},clientX:number,clientY:number){
 if(!rect.width||!rect.height||clientX<rect.left||clientY<rect.top||clientX>rect.left+rect.width||clientY>rect.top+rect.height)return null;
 const vb=cal.svg.viewBox;
 return {x:vb[0]+(clientX-rect.left)/rect.width*vb[2],y:vb[1]+(clientY-rect.top)/rect.height*vb[3]};
}
function interpolate(axis:SvgCalibration['axes']['x'],t:number){
 if(t===0)return axis.min;
 if(t===1)return axis.max;
 return axis.type==='log'
  ?Math.exp(Math.log(axis.min)+t*(Math.log(axis.max)-Math.log(axis.min)))
  :axis.min+(axis.max-axis.min)*t;
}
export function svgPointToData(cal:SvgCalibration,x:number,y:number){
 const p=cal.plot;
 if(!finite(x)||!finite(y)||x<p.x1||x>p.x2||y<p.y1||y>p.y2)return null;
 const tx=(x-p.x1)/(p.x2-p.x1),ty=(p.y2-y)/(p.y2-p.y1);
 return {x:interpolate(cal.axes.x,tx),y:interpolate(cal.axes.y,ty)};
}

function fraction(axis:SvgCalibration['axes']['x'],value:number){
 if(!finite(value)||value<axis.min||value>axis.max)return null;
 if(axis.type==='log')return (Math.log(value)-Math.log(axis.min))/(Math.log(axis.max)-Math.log(axis.min));
 return (value-axis.min)/(axis.max-axis.min);
}
/** Reproject stored data against the current plot. SVG Y increases downwards. */
export function dataToSvgPoint(cal:SvgCalibration,x:number,y:number){
 const tx=fraction(cal.axes.x,x),ty=fraction(cal.axes.y,y);
 if(tx===null||ty===null)return null;
 const p=cal.plot;
 return {x:p.x1+tx*(p.x2-p.x1),y:p.y2-ty*(p.y2-p.y1)};
}
