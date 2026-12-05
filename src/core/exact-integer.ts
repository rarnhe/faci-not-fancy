/** Exact signed decimal integers; no native BigInt or floating products.
 * Coordinate inputs are safe integers, but their products need not be.
 */
function magnitude(s:string){return s.replace(/^0+(?=\d)/,'');}
function compare(a:string,b:string){return a.length-b.length||(a<b?-1:a>b?1:0);}
function plus(a:string,b:string){let carry=0,s='';for(let i=a.length-1,j=b.length-1;i>=0||j>=0||carry;i--,j--){const n=(i>=0?Number(a.charAt(i)):0)+(j>=0?Number(b.charAt(j)):0)+carry;s=String(n%10)+s;carry=Math.floor(n/10);}return magnitude(s);}
function minus(a:string,b:string){let borrow=0,s='';for(let i=a.length-1,j=b.length-1;i>=0;i--,j--){let n=Number(a.charAt(i))-(j>=0?Number(b.charAt(j)):0)-borrow;borrow=n<0?1:0;if(borrow)n+=10;s=String(n)+s;}return magnitude(s);}
function neg(s:string){return s==='0'?s:s.charAt(0)==='-'?s.slice(1):'-'+s;}
function parts(s:string){return {negative:s.charAt(0)==='-',digits:magnitude(s.charAt(0)==='-'?s.slice(1):s)};}
export function exactAdd(a:string,b:string):string{const x=parts(a),y=parts(b);if(x.negative===y.negative){const v=plus(x.digits,y.digits);return x.negative?neg(v):v;}const c=compare(x.digits,y.digits);if(!c)return '0';const v=c>0?minus(x.digits,y.digits):minus(y.digits,x.digits);return (c>0?x.negative:y.negative)?neg(v):v;}
export function exactSub(a:string,b:string){return exactAdd(a,neg(b));}
export function exactMul(a:string,b:string):string{
 const x=parts(a),y=parts(b);if(x.digits==='0'||y.digits==='0')return '0';
 let out='0',zeros='';
 for(let i=y.digits.length-1;i>=0;i--){const d=Number(y.digits.charAt(i));let carry=0,s='';for(let j=x.digits.length-1;j>=0;j--){const v=Number(x.digits.charAt(j))*d+carry;s=String(v%10)+s;carry=Math.floor(v/10);}if(carry)s=String(carry)+s;out=plus(out,magnitude(s+zeros));zeros+='0';}
 return x.negative!==y.negative?neg(out):out;
}
export function roundRatio(n:string,d:string):number{
 const x=parts(n),y=parts(d);if(y.negative||y.digits==='0')throw Error('invalid denominator');
 let rem='0',q='';
 for(let i=0;i<x.digits.length;i++){rem=magnitude(rem+x.digits.charAt(i));let digit=0;while(compare(rem,y.digits)>=0){rem=minus(rem,y.digits);digit++;}q+=String(digit);}
 q=magnitude(q);const c=compare(plus(rem,rem),y.digits);
 if(c>0||(c===0&&Number(q.charAt(q.length-1))%2))q=plus(q,'1');
 const v=Number(x.negative?neg(q):q);if(!Number.isSafeInteger(v))throw Error('unsafe EMU result');return v;
}
