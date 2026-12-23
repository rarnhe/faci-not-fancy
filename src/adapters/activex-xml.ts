import type {XmlPort,XmlNode,XmlAttr} from '../ports/xml-port.ts';
declare const ActiveXObject:any;
export function createActiveXXmlPort():XmlPort{
 function convert(n:any):XmlNode{
  const attrs:XmlAttr[]=[],children:XmlNode[]=[],values:{[key:string]:string}={};
  const a=n.attributes;
  for(let i=0;i<a.length;i++){const v=a.item(i),name=String(v.nodeName),value=String(v.nodeValue);attrs.push({name,localName:String(v.baseName||name),value});values['$'+name]=value;}
  const nodes=n.childNodes;let text='';
  for(let i=0;i<nodes.length;i++){const c=nodes.item(i),kind=Number(c.nodeType);if(kind===1){const v=convert(c);children.push(v);text+=v.textContent||'';}else if(kind===3||kind===4)text+=String(c.nodeValue);}
  return {nodeType:1,localName:String(n.baseName||n.nodeName),textContent:text,childNodes:children,attributes:attrs,
   getAttribute(name){const v=values['$'+name];return v===undefined?null:v;},hasAttribute(name){return values['$'+name]!==undefined;}};
 }
 return {parse(s){
  if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('DTD prohibited');
  const doc=new ActiveXObject('Msxml2.DOMDocument.6.0');
  doc.async=false;doc.validateOnParse=false;doc.resolveExternals=false;doc.setProperty('ProhibitDTD',true);doc.preserveWhiteSpace=true;
  if(!doc.loadXML(s))throw Error('XML parse: '+String(doc.parseError.reason));
  return convert(doc.documentElement);
 }};
}
