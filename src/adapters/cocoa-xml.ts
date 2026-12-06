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
function preserveWhitespace(source:string){
 let start=-1,end=-1;
 for(let i=0;i<source.length;i++){
  if(source.charAt(i)!=='<')continue;
  if(source.slice(i,i+4)==='<!--'){const close=source.indexOf('-->',i+4);if(close<0)return {source,injected:false};i=close+2;continue;}
  if(source.charAt(i+1)==='?'||source.charAt(i+1)==='!'){const close=source.indexOf('>',i+2);if(close<0)return {source,injected:false};i=close;continue;}
  if(source.charAt(i+1)==='/')continue;
  let quote='';
  for(let j=i+1;j<source.length;j++){
   const ch=source.charAt(j);
   if(quote){if(ch===quote)quote='';}
   else if(ch==='"'||ch==="'")quote=ch;
   else if(ch==='>'){start=i;end=j;break;}
  }
  break;
 }
 if(start<0||end<0)return {source,injected:false};
 const tag=source.slice(start,end+1);
 if(/\bxml:space\s*=/i.test(tag))return {source,injected:false};
 const insertion=source.charAt(end-1)==='/'?end-1:end;
 return {source:source.slice(0,insertion)+' xml:space="preserve"'+source.slice(insertion),injected:true};
}
export function createCocoaXmlPort():XmlPort{
 ObjC.import('Foundation');
 function convert(n:any,injectedRoot=false):XmlNode{
  const attrs:XmlAttr[]=[],children:XmlNode[]=[],values:Record<string,string>={};
  // NSXML exposes namespace declarations separately from ordinary attributes.
  // Preserve qualified names for getAttribute and local names for OOXML.
  const attributes=ObjC.unwrap(n.attributes)||[];
  for(let i=0;i<attributes.length;i++){
   const a=attributes[i],name=string(a.name),value=string(a.stringValue);
   if(injectedRoot&&name==='xml:space')continue;
   attrs.push({localName:string(a.localName)||name,value});values['$'+name]=value;
  }
  let text='';
  const count=Number(n.childCount);
  for(let i=0;i<count;i++){
   const c=n.childAtIndex(i),kind=Number(c.kind);
   if(kind===ELEMENT){const v=convert(c);children.push(v);text+=v.textContent||'';}
   else if(kind===TEXT)text+=string(c.stringValue); // includes CDATA
  }
  const value=string(n.stringValue);
  return {nodeType:1,localName:string(n.localName)||string(n.name),textContent:value!==''?value:text,childNodes:children,attributes:attrs,
   getAttribute(name){const value=values['$'+name];return value===undefined?null:value;},
   hasAttribute(name){return values['$'+name]!==undefined;}};
 }
 return {parse(s){
  // Same conservative pre-parse DTD policy as Node and Windows.
  if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('DTD prohibited');
  const error=Ref();
  const prepared=preserveWhitespace(s);
  const doc=$.NSXMLDocument.alloc.initWithXMLStringOptionsError(prepared.source,OPTIONS,error);
  const issue=error[0];
  if(!doc||doc.isNil()||(issue&&!issue.isNil()))throw Error('XML parse failed'+(issue&&!issue.isNil()?': '+string(issue.localizedDescription):''));
  const root=doc.rootElement;
  if(!root||root.isNil()||Number(root.kind)!==ELEMENT)throw Error('XML root missing');
  // Return a detached JS tree, not an ObjC object retained by application state.
  return convert(root,prepared.injected);
 }};
}
+name]=value;
  }
  let text='';
  const count=Number(n.childCount);
  for(let i=0;i<count;i++){
   const c=n.childAtIndex(i),kind=Number(c.kind);
   if(kind===ELEMENT){const v=convert(c);children.push(v);text+=v.textContent||'';}
   else if(kind===TEXT)text+=string(c.stringValue); // includes CDATA
  }
  const value=string(n.stringValue);
  return {nodeType:1,localName:string(n.localName)||string(n.name),textContent:value!==''?value:text,childNodes:children,attributes:attrs,
   getAttribute(name){const value=values['$'+name];return value===undefined?null:value;},
   hasAttribute(name){return values['$'+name]!==undefined;}};
 }
 return {parse(s){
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
