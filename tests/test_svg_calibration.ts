import test from 'node:test';
import assert from 'node:assert/strict';
import {dataToSvgPoint,parseSvgCalibration,svgPointFromClient,svgPointToData} from '../src/shared/svg_calibration.ts';
const source={svg:{width:900,height:900,viewBox:[0,0,900,900]},plot:{x1:135,x2:900,y1:63,y2:810},
 axes:{x:{type:'log',min:0.3,max:1000,unit:'Hz'},y:{type:'log',min:0.01,max:180,unit:'μm/s'}}};
test('SVG calibration maps plot coordinates through logarithmic axes',()=>{
 const c=parseSvgCalibration(source),p=svgPointToData(c,135,63);
 assert.deepEqual(p,{x:0.3,y:180});
 const q=svgPointToData(c,900,810);assert.ok(q);
 assert.ok(Math.abs(q.x-1000)<1e-9);assert.ok(Math.abs(q.y-0.01)<1e-12);
 const mid=svgPointToData(c,517.5,436.5);assert.ok(mid);
 assert.ok(Math.abs(mid.x-Math.sqrt(300))<1e-9);
 assert.ok(Math.abs(mid.y-Math.sqrt(1.8))<1e-9);
 assert.equal(svgPointToData(c,134,63),null);
});
test('display zoom and CSS scaling do not change SVG coordinate conversion',()=>{
 const c=parseSvgCalibration(source);
 const p=svgPointFromClient(c,{left:100,top:50,width:450,height:450},325,275);
 assert.deepEqual(p,{x:450,y:450});
 const d=svgPointToData(c,p!.x,p!.y);
 assert.ok(d&&d.x>0.3&&d.x<1000&&d.y>0.01&&d.y<180);
});
test('linear axes, nonzero viewBox origins and invalid logarithmic metadata',()=>{
 const c=parseSvgCalibration({svg:{width:400,height:200,viewBox:[10,20,400,200]},plot:{x1:30,x2:390,y1:40,y2:190},
  axes:{x:{type:'linear',min:0,max:10,unit:'Hz'},y:{type:'linear',min:-5,max:5,unit:'g'}}});
 assert.deepEqual(svgPointToData(c,210,115),{x:5,y:0});
 assert.deepEqual(svgPointFromClient(c,{left:0,top:0,width:400,height:200},200,100),{x:210,y:120});
 assert.throws(()=>parseSvgCalibration({...source,axes:{...source.axes,x:{type:'log',min:0,max:10,unit:'Hz'}}}));
});

test('marker projection round trips linear, logarithmic and mixed axes including plot edges',()=>{
 const linear={type:'linear',min:-10,max:40,unit:'g'};
 for(const x of [linear,source.axes.x])for(const y of [linear,source.axes.y]){
  const cal=parseSvgCalibration({...source,axes:{x,y}});
  for(const [sx,sy] of [[135,63],[900,810],[166.75,201.5],[599.25,744.75]]){
   const data=svgPointToData(cal,sx,sy);assert.ok(data);
   const point=dataToSvgPoint(cal,data.x,data.y);assert.ok(point);
   assert.ok(Math.abs(point.x-sx)<1e-9&&Math.abs(point.y-sy)<1e-9);
  }
 }
 const cal=parseSvgCalibration(source);
 for(const [x,y] of [[0,1],[0.2,1],[1,-1],[1,200],[Infinity,2],[1,NaN]])
  assert.equal(dataToSvgPoint(cal,x,y),null);
 assert.equal(svgPointToData(cal,NaN,200),null);
});
