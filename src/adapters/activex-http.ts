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
const transport="\n$ErrorActionPreference='Stop'\n$ProgressPreference='SilentlyContinue'\n$listener=New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback),__PORT__\n$parent=$null\ntry { $pp=(Get-CimInstance Win32_Process -Filter (\"ProcessId=\"+$PID)).ParentProcessId; $parent=[System.Diagnostics.Process]::GetProcessById($pp) } catch {}\ntry {\n $listener.Start(32)\n [Console]::WriteLine('READY '+$listener.LocalEndpoint.Port)\n while ($true) {\n  while (!$listener.Pending()) {\n   if ($parent -and $parent.HasExited) { return }\n   Start-Sleep -Milliseconds 50\n  }\n  $client=$listener.AcceptTcpClient()\n  try {\n   $client.ReceiveTimeout=5000\n   $client.SendTimeout=5000\n   $stream=$client.GetStream()\n   $raw=New-Object System.IO.MemoryStream\n   $state=0\n   while ($state -lt 4) {\n    $b=$stream.ReadByte()\n    if ($b -lt 0) { throw 'Client closed' }\n    $raw.WriteByte([byte]$b)\n    if ($raw.Length -gt 65536) { throw 'Headers too large' }\n    if (($state -eq 0 -or $state -eq 2) -and $b -eq 13) { $state++ }\n    elseif (($state -eq 1 -or $state -eq 3) -and $b -eq 10) { $state++ }\n    elseif ($b -eq 13) { $state=1 } else { $state=0 }\n   }\n   $head=[System.Text.Encoding]::ASCII.GetString($raw.ToArray())\n   $m=[regex]::Match($head,'(?im)^Content-Length:\\s*(\\d+)\\s*\\r?$')\n   $remaining=0L\n   if ($m.Success) { $remaining=[long]$m.Groups[1].Value }\n   if ($remaining -gt 2097152 -or $remaining -lt 0) { throw 'Body too large' }\n   $buf=New-Object byte[] 65536\n   while ($remaining -gt 0) {\n    $n=$stream.Read($buf,0,[int][Math]::Min($remaining,$buf.Length))\n    if ($n -le 0) { throw 'Incomplete body' }\n    $raw.Write($buf,0,$n)\n    $remaining-=$n\n   }\n   [Console]::WriteLine([Convert]::ToBase64String($raw.ToArray()))\n   $response=[Console]::ReadLine()\n   if ($null -eq $response) { return }\n   $data=[Convert]::FromBase64String($response)\n   $stream.Write($data,0,$data.Length)\n   $stream.Flush()\n  } catch {\n   try { $msg=[Text.Encoding]::ASCII.GetBytes(\"HTTP/1.1 400 Bad Request\"+[char]13+[char]10+\"Content-Length: 0\"+[char]13+[char]10+\"Connection: close\"+[char]13+[char]10+[char]13+[char]10); $client.GetStream().Write($msg,0,$msg.Length) } catch {}\n  } finally { if ($raw) {$raw.Dispose()}; $client.Close() }\n }\n} finally { $listener.Stop() }\n";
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
