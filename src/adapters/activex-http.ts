import {base64,unbase64,bytes} from '../core/binary.ts';
import {parseHttpRequest,wireResponse} from '../core/http-wire.ts';
import {json} from '../core/application.ts';
import type {HttpHandler} from '../ports/http-port.ts';
declare const ActiveXObject:any;
/**
 * WSH has no built-in listening socket COM object. The inbox Windows
 * PowerShell/.NET transport only frames loopback TCP bytes over stdio;
 * every route, ZIP/XML, coordinate, scene and note operation remains JS.
 * No .ps1, executable, Node process or external runtime is distributed.
 */
const transport=String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$listener=New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback),__PORT__
$parent=$null
try { $pp=(Get-CimInstance Win32_Process -Filter ("ProcessId="+$PID)).ParentProcessId; $parent=[System.Diagnostics.Process]::GetProcessById($pp) } catch {}
try {
 $listener.Start(32)
 [Console]::WriteLine('READY '+$listener.LocalEndpoint.Port)
 while ($true) {
  while (!$listener.Pending()) {
   if ($parent -and $parent.HasExited) { return }
   Start-Sleep -Milliseconds 50
  }
  $client=$listener.AcceptTcpClient()
  try {
   $client.ReceiveTimeout=5000
   $client.SendTimeout=5000
   $stream=$client.GetStream()
   $raw=New-Object System.IO.MemoryStream
   $state=0
   while ($state -lt 4) {
    $b=$stream.ReadByte()
    if ($b -lt 0) { throw 'Client closed' }
    $raw.WriteByte([byte]$b)
    if ($raw.Length -gt 65536) { throw 'Headers too large' }
    if (($state -eq 0 -or $state -eq 2) -and $b -eq 13) { $state++ }
    elseif (($state -eq 1 -or $state -eq 3) -and $b -eq 10) { $state++ }
    elseif ($b -eq 13) { $state=1 } else { $state=0 }
   }
   $head=[System.Text.Encoding]::ASCII.GetString($raw.ToArray())
   $m=[regex]::Match($head,'(?im)^Content-Length:\s*(\d+)\s*\r?$')
   $remaining=0L
   if ($m.Success) { $remaining=[long]$m.Groups[1].Value }
   if ($remaining -gt 2097152 -or $remaining -lt 0) { throw 'Body too large' }
   $buf=New-Object byte[] 65536
   while ($remaining -gt 0) {
    $n=$stream.Read($buf,0,[int][Math]::Min($remaining,$buf.Length))
    if ($n -le 0) { throw 'Incomplete body' }
    $raw.Write($buf,0,$n)
    $remaining-=$n
   }
   [Console]::WriteLine([Convert]::ToBase64String($raw.ToArray()))
   $response=[Console]::ReadLine()
   if ($null -eq $response) { return }
   $data=[Convert]::FromBase64String($response)
   $stream.Write($data,0,$data.Length)
   $stream.Flush()
  } catch {
   try { $msg=[Text.Encoding]::ASCII.GetBytes("HTTP/1.1 400 Bad Request"+[char]13+[char]10+"Content-Length: 0"+[char]13+[char]10+"Connection: close"+[char]13+[char]10+[char]13+[char]10); $client.GetStream().Write($msg,0,$msg.Length) } catch {}
  } finally { if ($raw) {$raw.Dispose()}; $client.Close() }
 }
} finally { $listener.Stop() }
`;
function encodedCommand(s:string){const data=bytes(s.length*2);for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);data[i*2]=c&255;data[i*2+1]=c>>>8;}return base64(data);}
export function serveActiveXHttp(port:number,handler:HttpHandler,ready:(port:number)=>void){
 const shell=new ActiveXObject('WScript.Shell');
 const ps=String(shell.ExpandEnvironmentStrings('%SystemRoot%'))+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
 const command='"'+ps+'" -NoLogo -NoProfile -NonInteractive -EncodedCommand '+encodedCommand(transport.replace('__PORT__',String(port)));
 const child=shell.Exec(command);
 try{
  const hello=String(child.StdOut.ReadLine()),m=/^READY (\d+)$/.exec(hello);
  if(!m)throw Error('Windows loopback transport failed: '+hello+' '+String(child.StdErr.ReadAll()));
  ready(Number(m[1]));
  while(!child.StdOut.AtEndOfStream){
   const line=String(child.StdOut.ReadLine());if(!line)continue;
   let res;try{const req=parseHttpRequest(unbase64(line));if(!req)throw Error('Empty HTTP request');res=handler(req);}catch(e){res=json({error:String(e)},400);}
   child.StdIn.WriteLine(base64(wireResponse(res)));
  }
  if(Number(child.ExitCode)!==0)throw Error('Windows transport terminated: '+String(child.StdErr.ReadAll()));
 }finally{try{child.StdIn.Close();}catch(e){}if(Number(child.Status)===0)child.Terminate();}
}
