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
 return axis.type==='log'?axis.min*Math.pow(axis.max/axis.min,t):axis.min+(axis.max-axis.min)*t;
}
export function svgPointToData(cal:SvgCalibration,x:number,y:number){
 const p=cal.plot;
 if(x<p.x1||x>p.x2||y<p.y1||y>p.y2)return null;
 const tx=(x-p.x1)/(p.x2-p.x1),ty=(p.y2-y)/(p.y2-p.y1);
 return {x:interpolate(cal.axes.x,tx),y:interpolate(cal.axes.y,ty)};
}
