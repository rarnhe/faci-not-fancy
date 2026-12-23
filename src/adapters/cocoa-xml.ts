import type {XmlPort,XmlNode,XmlAttr} from '../ports/xml-port.ts';
declare const ObjC:any;
declare const $:any;
declare const Ref:any;

// NSXMLNodeOptions.h: use numeric SDK constants so JXA does not depend on
// enum availability in the Objective-C bridge metadata.
// No validation, recovery, XInclude or external entity loading.
const OPTIONS=(1<<19)|(1<<21)|(1<<23)|(1<<24)|(1<<25);
const ELEMENT=2,TEXT=7; // NSXMLNodeKind, not W3C DOM nodeType.
function string(v:any):string{
 const value=typeof v==='string'?v:ObjC.unwrap(v);
 return value===undefined||value===null?'':String(value);
}
export function createCocoaXmlPort():XmlPort{
 ObjC.import('Foundation');
 function convert(n:any):XmlNode{
  const attrs:XmlAttr[]=[],children:XmlNode[]=[],values:Record<string,string>={};
  // NSXML exposes namespace declarations separately from ordinary attributes.
  // Preserve qualified names for getAttribute and local names for OOXML.
  const attributes=ObjC.unwrap(n.attributes)||[];
  for(let i=0;i<attributes.length;i++){
   const a=attributes[i],name=string(a.name),value=string(a.stringValue);
   attrs.push({name,localName:string(a.localName)||name,value});values['$'+name]=value;
  }
  let text='';
  const count=Number(n.childCount);
  for(let i=0;i<count;i++){
   const c=n.childAtIndex(i),kind=Number(c.kind);
   if(kind===ELEMENT){const v=convert(c);children.push(v);text+=v.textContent||'';}
   else if(kind===TEXT)text+=string(c.stringValue); // includes CDATA
  }
  return {nodeType:1,localName:string(n.localName)||string(n.name),textContent:text,childNodes:children,attributes:attrs,
   getAttribute(name){const value=values['$'+name];return value===undefined?null:value;},
   hasAttribute(name){return values['$'+name]!==undefined;}};
 }
 return {parse(s){
  if(!/\S/.test(s))throw Error('XML input is empty');
  // Same conservative pre-parse DTD policy as Node and Windows.
  if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('DTD prohibited');
  const error=Ref();
  const doc=$.NSXMLDocument.alloc.initWithXMLStringOptionsError(s,OPTIONS,error);
  const issue=error[0];
  if(!doc||doc.isNil()||(issue&&!issue.isNil()))throw Error('XML parse failed'+(issue&&!issue.isNil()?': '+string(issue.localizedDescription):''));
  const root=doc.rootElement;
  if(!root||root.isNil()||Number(root.kind)!==ELEMENT)throw Error('XML root missing');
  // Return a detached JS tree, not an ObjC object retained by application state.
  return convert(root);
 }};
}
