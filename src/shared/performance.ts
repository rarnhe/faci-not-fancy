export class StartupDiagnostics {
 readonly host:string;
 private enabled:boolean;
 private readonly startedAt:number;
 private readonly write:(line:string)=>void;
 private readonly entries:{name:string;elapsed:number;unit?:string}[]=[];
 private reported=false;
 private excludedElapsed=0;
 private concurrentElapsedCorrection=0;
 constructor(host:string,enabled:boolean,write:(line:string)=>void){
  this.host=host;this.enabled=enabled;this.write=write;this.startedAt=Date.now();
 }
 enable(){this.enabled=true;}
 isProfiling(){return this.enabled;}
 recordDeferred(name:string,value:number,unit='ms'){
  if(this.enabled)this.write('[FACI PERF] '+this.host+' '+name+': '+value+' '+unit+' (deferred)');
 }
 isEnabled(){return this.enabled&&!this.reported;}
 measureDiagnostic<T>(work:()=>T):T{const started=Date.now();try{return work();}finally{this.excludedElapsed+=Date.now()-started;}}
 excludedElapsedTotal():number{return this.excludedElapsed;}
 addConcurrentElapsedCorrection(elapsed:number){if(this.enabled&&!this.reported)this.concurrentElapsedCorrection+=Math.max(0,elapsed);}
 measure<T>(name:string,work:()=>T):T{
  if(!this.enabled||this.reported)return work();
  const started=Date.now();
  try{return work();}finally{this.entries.push({name,elapsed:Date.now()-started});}
 }
 measureAsync<T>(name:string,work:()=>Promise<T>):Promise<T>{
  if(!this.enabled||this.reported)return work();
  const started=Date.now();
  return work().then(value=>{
   this.entries.push({name,elapsed:Date.now()-started});return value;
  },error=>{
   this.entries.push({name,elapsed:Date.now()-started});throw error;
  });
 }
 record(name:string,elapsed:number){
  if(this.enabled&&!this.reported)this.entries.push({name,elapsed:Math.max(0,elapsed),unit:' ms'});
 }
 recordValue(name:string,value:number,unit:string){
  if(this.enabled&&!this.reported)this.entries.push({name,elapsed:Math.max(0,value),unit:unit?' '+unit:''});
 }
 measureDeferred<T>(name:string,work:()=>T):T{
  if(!this.enabled)return work();
  const started=Date.now();
  try{return work();}finally{this.write('[FACI PERF] '+this.host+' '+name+': '+(Date.now()-started)+' ms (deferred)');}
 }
 report(){
  if(!this.enabled||this.reported)return;
  this.reported=true;
  this.write('[FACI PERF] '+this.host+' startup.total: '+Math.max(0,Date.now()-this.startedAt-this.excludedElapsed+this.concurrentElapsedCorrection)+' ms');
  for(const entry of this.entries)this.write('[FACI PERF] '+this.host+' '+entry.name+': '+entry.elapsed+(entry.unit??' ms'));
 }
}
