import {DOMParser} from '@xmldom/xmldom';
import type {XmlPort,XmlNode} from '../ports/xml-port.ts';
export function createNodeXmlPort():XmlPort{return {parse(s){
 if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('DTD prohibited');
 const doc=new DOMParser({errorHandler:{warning:()=>{},error:m=>{throw Error(m);},fatalError:m=>{throw Error(m);}}}).parseFromString(s,'application/xml');
 if(!doc.documentElement)throw Error('XML root missing');return doc.documentElement as unknown as XmlNode;
}};}
