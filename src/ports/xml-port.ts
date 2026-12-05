/** Small structural DOM interface; host adapters may use native DOM or JS. */
export interface XmlAttr {localName:string;value:string}
export interface XmlNode {
 nodeType:number;localName:string;textContent:string|null;
 childNodes:ArrayLike<XmlNode>;attributes:ArrayLike<XmlAttr>;
 getAttribute(name:string):string|null;
 hasAttribute(name:string):boolean;
}
export interface XmlPort {parse(text:string):XmlNode}
