import {base64,unbase64,bytes} from '../shared/binary.ts';
import {parseHttpRequest,wireResponse} from '../shared/http-wire.ts';
import {json} from '../core/application.ts';
import type {HttpHandler} from '../ports/http-port.ts';
declare const ActiveXObject:any;
declare const WScript:any;
/**
 * Silent Windows transport: hidden PowerShell listens on two loopback
 * ports. A private authenticated control endpoint exchanges raw HTTP
 * bytes with WSH via WinHTTP; business logic remains in this JS host.
 * No Exec, inherited stdio, external script or installed runtime.
 */
const transport="$ErrorActionPreference='Stop'\n$ProgressPreference='SilentlyContinue'\n$dir=__RENDEZVOUS__\n$scriptStartedTicks=[DateTime]::UtcNow.Ticks\n[IO.File]::WriteAllText((Join-Path $dir 'started.txt'),$scriptStartedTicks.ToString())\n$public=$null\n$control=$null\n$pending=$null\n$parent=$null\n$published=$false\n$token=[Guid]::NewGuid().ToString('N')+[Guid]::NewGuid().ToString('N')\n$ascii=[Text.Encoding]::ASCII\n$utf8=New-Object Text.UTF8Encoding($false)\n$crlf=[string][char]13+[char]10\n$last=[DateTime]::UtcNow\n$dispatched=$false\n$startupWatch=[Diagnostics.Stopwatch]::StartNew()\nfunction Send-Control($stream,[int]$status,[string]$body) {\n $data=$ascii.GetBytes($body)\n $header=$ascii.GetBytes(\"HTTP/1.1 $status Response\"+$crlf+\"Content-Type: text/plain; charset=us-ascii\"+$crlf+\"Content-Length: \"+$data.Length+$crlf+\"Connection: close\"+$crlf+\"Cache-Control: no-store\"+$crlf+$crlf)\n $stream.Write($header,0,$header.Length)\n if($data.Length){$stream.Write($data,0,$data.Length)}\n $stream.Flush()\n}\nfunction Read-Request($stream,[long]$limit,[string]$requiredToken) {\n $raw=New-Object IO.MemoryStream\n try {\n  $state=0\n  while($state -lt 4){\n   $b=$stream.ReadByte()\n   if($b -lt 0){throw 'Client closed'}\n   $raw.WriteByte([byte]$b)\n   if($raw.Length -gt 65536){throw 'Headers too large'}\n   if(($state -eq 0 -or $state -eq 2) -and $b -eq 13){$state++}\n   elseif(($state -eq 1 -or $state -eq 3) -and $b -eq 10){$state++}\n   elseif($b -eq 13){$state=1}else{$state=0}\n  }\n  $head=$ascii.GetString($raw.ToArray())\n  if($requiredToken){\n   $auth=[regex]::Matches($head,'(?im)^X-FACI-Token:[ \\t]*([a-f0-9]+)[ \\t]*\\r?$')\n   if($auth.Count -ne 1 -or $auth[0].Groups[1].Value -cne $requiredToken){throw 'Unauthorized control request'}\n  }\n  if($head -match '(?im)^Transfer-Encoding:'){throw 'Transfer-Encoding unsupported'}\n  $lengths=[regex]::Matches($head,'(?im)^Content-Length:[ \\t]*(\\d+)[ \\t]*\\r?$')\n  if($lengths.Count -gt 1){throw 'Duplicate Content-Length'}\n  $remaining=0L\n  if($lengths.Count){$remaining=[long]$lengths[0].Groups[1].Value}\n  if($remaining -gt $limit -or $remaining -lt 0){throw 'Body too large'}\n  $bodyStart=$raw.Length\n  $buf=New-Object byte[] 65536\n  while($remaining -gt 0){\n   $n=$stream.Read($buf,0,[int][Math]::Min($remaining,$buf.Length))\n   if($n -le 0){throw 'Incomplete body'}\n   $raw.Write($buf,0,$n)\n   $remaining-=$n\n  }\n  return @{Head=$head;Raw=$raw.ToArray();BodyStart=[int]$bodyStart}\n }finally{$raw.Dispose()}\n}\ntry{\n $publicConstructWatch=[Diagnostics.Stopwatch]::StartNew()\n $public=New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback),__PORT__\n $publicConstructWatch.Stop()\n $publicConstructElapsed=$publicConstructWatch.ElapsedMilliseconds\n $publicStartWatch=[Diagnostics.Stopwatch]::StartNew()\n $public.Start(32)\n $publicStartWatch.Stop()\n $publicStartElapsed=$publicStartWatch.ElapsedMilliseconds\n $controlConstructWatch=[Diagnostics.Stopwatch]::StartNew()\n $control=New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback),0\n $controlConstructWatch.Stop()\n $controlConstructElapsed=$controlConstructWatch.ElapsedMilliseconds\n $controlStartWatch=[Diagnostics.Stopwatch]::StartNew()\n $control.Start(8)\n $controlStartWatch.Stop()\n $controlStartElapsed=$controlStartWatch.ElapsedMilliseconds\n $listenerElapsed=$publicConstructElapsed+$publicStartElapsed+$controlConstructElapsed+$controlStartElapsed\n $bootstrapElapsed=$startupWatch.ElapsedMilliseconds\n $publishWatch=[Diagnostics.Stopwatch]::StartNew()\n $ready=@{port=$public.LocalEndpoint.Port;control=$control.LocalEndpoint.Port;token=$token;pid=$PID;timing=@{listener_create_ms=$listenerElapsed;powershell_bootstrap_ms=$bootstrapElapsed;public_construct_ms=$publicConstructElapsed;public_start_ms=$publicStartElapsed;control_construct_ms=$controlConstructElapsed;control_start_ms=$controlStartElapsed}}|ConvertTo-Json -Compress\n [IO.File]::WriteAllText((Join-Path $dir 'ready.tmp'),$ready,$utf8)\n [IO.File]::Move((Join-Path $dir 'ready.tmp'),(Join-Path $dir 'ready.json'))\n $publishWatch.Stop()\n $readyPublishElapsed=$publishWatch.ElapsedMilliseconds\n $published=$true\n $last=[DateTime]::UtcNow\n $stop=$false\n while(!$stop){\n  $lease=30\n  if($dispatched){$lease=300}\n  if(([DateTime]::UtcNow-$last).TotalSeconds -gt $lease){break}\n  if($control.Pending()){\n   $conn=$control.AcceptTcpClient()\n   try{\n    $conn.ReceiveTimeout=5000\n    $conn.SendTimeout=10000\n    $stream=$conn.GetStream()\n    $req=Read-Request $stream 190000000 $token\n    $line=$req.Head.Split([char]13)[0]\n    if($line -match '^POST /next HTTP/1\\.[01]$'){\n     $last=[DateTime]::UtcNow\n     if($pending -and !$dispatched){\n      $dispatched=$true\n      Send-Control $stream 200 ([Convert]::ToBase64String($pendingRaw))\n     }else{Send-Control $stream 204 ''}\n    }elseif($line -match '^POST /reply HTTP/1\\.[01]$' -and $pending -and $dispatched){\n     $last=[DateTime]::UtcNow\n     try{\n      $body=$ascii.GetString($req.Raw,$req.BodyStart,$req.Raw.Length-$req.BodyStart)\n      $data=[Convert]::FromBase64String($body)\n      $clientStream=$pending.GetStream()\n      $clientStream.Write($data,0,$data.Length)\n      $clientStream.Flush()\n     }catch{}finally{$pending.Close();$pending=$null;$pendingRaw=$null;$dispatched=$false}\n     Send-Control $stream 200 ''\n    }elseif($line -match '^POST /stop HTTP/1\\.[01]$'){\n     Send-Control $stream 200 ''\n     $stop=$true\n    }else{Send-Control $stream 409 ''}\n   }catch{try{Send-Control ($conn.GetStream()) 403 ''}catch{}}\n   finally{$conn.Close()}\n  }\n  if(!$stop -and !$pending -and $public.Pending()){\n   $client=$public.AcceptTcpClient()\n   try{\n    $client.ReceiveTimeout=5000\n    $client.SendTimeout=10000\n    $req=Read-Request ($client.GetStream()) 2097152 ''\n    $pendingRaw=$req.Raw\n    $pending=$client\n    $dispatched=$false\n   }catch{try{Send-Control ($client.GetStream()) 400 ''}catch{};$client.Close()}\n  }\n  Start-Sleep -Milliseconds 15\n }\n}catch{\n if(!$published){try{[IO.File]::WriteAllText((Join-Path $dir 'error.txt'),$_.Exception.Message,$utf8)}catch{}}\n}finally{\n if($pending){$pending.Close()}\n if($public){$public.Stop()}\n if($control){$control.Stop()}\n if($published){try{[IO.Directory]::Delete($dir,$true)}catch{}}\n}\n";
function encodedCommand(s:string){const data=bytes(s.length*2);for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);data[i*2]=c&255;data[i*2+1]=c>>>8;}return base64(data);}
type HttpDiagnostics={record(name:string,elapsed:number):void;excludedElapsedTotal?():number;addConcurrentElapsedCorrection?(elapsed:number):void};
type PreparedTransport={shell:any;fso:any;dir:string;processStart:number;launchReturned:number;excludedElapsedAtLaunch:number};
let preparedTransport:PreparedTransport|null=null;
function launchTransport(port:number,excludedElapsedAtLaunch=0):PreparedTransport{
 const shell=new ActiveXObject('WScript.Shell'),fso=new ActiveXObject('Scripting.FileSystemObject');
 const temp=String(fso.GetSpecialFolder(2).Path);let dir='';
 for(let i=0;i<20;i++){const candidate=String(fso.BuildPath(temp,'faci-http-'+fso.GetTempName()));try{fso.CreateFolder(candidate);dir=candidate;break;}catch(e){}}
 if(!dir)throw Error('Cannot create Windows transport rendezvous');
 const ps=String(shell.ExpandEnvironmentStrings('%SystemRoot%'))+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
 const script=transport.replace('__PORT__',String(port)).replace('__RENDEZVOUS__',()=>" '"+dir.replace(/'/g,"''")+"'");
 const command='"'+ps+'" -NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand '+encodedCommand(script);
 const processStart=Date.now();shell.Run(command,0,false);const launchReturned=Date.now();
 return {shell,fso,dir,processStart,launchReturned,excludedElapsedAtLaunch};
}
export function prepareActiveXHttp(port:number,diagnostics?:HttpDiagnostics){
 if(preparedTransport)throw Error('Windows HTTP transport is already prepared');
 preparedTransport=launchTransport(port,diagnostics?.excludedElapsedTotal?.()??0);
 if(diagnostics)diagnostics.record('http.process.launch',preparedTransport.launchReturned-preparedTransport.processStart);
}
export function cancelActiveXHttpPreparation(){
 const p=preparedTransport;preparedTransport=null;
 if(p)try{if(p.fso.FolderExists(p.dir))p.fso.DeleteFolder(p.dir,true);}catch(e){}
}
export function serveActiveXHttp(port:number,handler:HttpHandler,ready:(port:number)=>void,shouldStop:()=>boolean,diagnostics?:HttpDiagnostics){
 const prepared=preparedTransport;preparedTransport=null;
 const active=prepared||launchTransport(port,diagnostics?.excludedElapsedTotal?.()??0);
 const shell=active.shell,fso=active.fso,dir=active.dir;
 const readText=(path:string)=>{const s=new ActiveXObject('ADODB.Stream');s.Type=2;s.Charset='utf-8';s.Open();try{s.LoadFromFile(path);return String(s.ReadText(-1));}finally{s.Close();}};
 const readyPath=String(fso.BuildPath(dir,'ready.json')),errorPath=String(fso.BuildPath(dir,'error.txt'));
 let control=0,token='';
 const request=(path:string,body:string)=>{
  const http=new ActiveXObject('WinHttp.WinHttpRequest.5.1');
  http.SetProxy(1); // direct, never a corporate/system proxy
  http.SetTimeouts(2000,2000,15000,15000);
  http.SetAutoLogonPolicy(2); // never send Windows credentials
  http.Open('POST','http://127.0.0.1:'+control+path,false);
  http.SetRequestHeader('X-FACI-Token',token);
  http.SetRequestHeader('Content-Type','text/plain; charset=us-ascii');
  http.Send(body);
  return {status:Number(http.Status),body:String(http.ResponseText)};
 };
 try{
  const processStart=active.processStart,launchReturned=active.launchReturned;
  if(diagnostics&&!prepared)diagnostics.record('http.process.launch',launchReturned-processStart);
  const deadline=Date.now()+30000,readyWaitStarted=Date.now();
  let readyPolls=0;
  while(!fso.FileExists(readyPath)){
   readyPolls++;
   if(fso.FileExists(errorPath))throw Error('Windows loopback transport failed: '+readText(errorPath));
   if(Date.now()>=deadline)throw Error('Windows loopback transport startup timed out');
   WScript.Sleep(50);
  }
  const readyDetected=Date.now();
  const readyText=readText(readyPath);
  const handshakeRead=Date.now();
  const info=JSON.parse(readyText);
  if(diagnostics){
   const readyWait=readyDetected-readyWaitStarted;
   const prepareWall=readyWaitStarted-launchReturned;
   const excludedDuringPrepare=Math.max(0,(diagnostics.excludedElapsedTotal?.()??active.excludedElapsedAtLaunch)-active.excludedElapsedAtLaunch);
   const prepareElapsed=Math.max(0,prepareWall-excludedDuringPrepare);
   const readyWall=readyDetected-launchReturned;
   const firstInstructionPath=String(fso.BuildPath(dir,'started.txt'));
   let firstInstruction=0;
   if(fso.FileExists(firstInstructionPath)){
    const ticks=Number(readText(firstInstructionPath));
    if(ticks>0)firstInstruction=Math.max(0,ticks/10000-62135596800000-launchReturned);
   }
   const bootstrap=Number(info.timing?.powershell_bootstrap_ms)||0;
   // The child listener starts while the main host parses the workbook. Profile-only
   // CRC benchmarks are excluded from normal startup, but the child startup they
   // overlap remains on the critical path.
   const childReadyElapsed=firstInstruction+bootstrap;
   const effectiveReady=Math.max(prepareElapsed,childReadyElapsed);
   const overlapCorrection=Math.max(0,effectiveReady-(prepareElapsed+readyWait));
   diagnostics.record('http.prepare.wall',prepareWall);
   diagnostics.record('http.prepare.elapsed',prepareElapsed);
   diagnostics.record('http.ready.detect.wall',readyWall);
   diagnostics.record('http.ready.detect',effectiveReady);
   diagnostics.record('http.ready.wait',readyWait);
   diagnostics.record('http.ready.overlap.correction',overlapCorrection);
   diagnostics.record('http.ready.handshake.read',handshakeRead-readyDetected);
   diagnostics.record('http.ready.polls',readyPolls);
   if(overlapCorrection)diagnostics.addConcurrentElapsedCorrection?.(overlapCorrection);
   if(firstInstruction)diagnostics.record('http.process.first_instruction',firstInstruction);
   if(info.timing){
    diagnostics.record('http.powershell.bootstrap',bootstrap);
    diagnostics.record('http.listener.create',Number(info.timing.listener_create_ms)||0);
    diagnostics.record('http.public.construct',Number(info.timing.public_construct_ms)||0);
    diagnostics.record('http.public.start',Number(info.timing.public_start_ms)||0);
    diagnostics.record('http.control.construct',Number(info.timing.control_construct_ms)||0);
    diagnostics.record('http.control.start',Number(info.timing.control_start_ms)||0);
   }
  }
  if(!Number.isSafeInteger(info.port)||info.port<1||info.port>65535||!Number.isSafeInteger(info.control)||info.control<1||info.control>65535||!(/^[a-f0-9]{64}$/.test(info.token)))throw Error('Invalid Windows transport handshake');
  control=info.control;token=info.token;
  ready(info.port);
  while(!shouldStop()){
   const next=request('/next','');
   if(next.status===204){WScript.Sleep(80);continue;}
   if(next.status!==200)throw Error('Windows transport poll failed: '+next.status);
   let res;try{const req=parseHttpRequest(unbase64(next.body));if(!req)throw Error('Empty HTTP request');res=handler(req);}catch(e){res=json({error:String(e)},400);}
   const reply=request('/reply',base64(wireResponse(res)));
   if(reply.status!==200)throw Error('Windows transport reply failed: '+reply.status);
  }
 }finally{
  if(control&&token)try{request('/stop','');}catch(e){}
  try{if(fso.FolderExists(dir))fso.DeleteFolder(dir,true);}catch(e){}
 }
}
