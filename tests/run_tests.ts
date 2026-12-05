import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const steps=[['typecheck',['node_modules/typescript/bin/tsc','--noEmit']],['build',['build.ts']],['unit and integration',['--test','tests/test_cad_geometry.ts','tests/test_cad_ui.ts','tests/test_backend.ts','tests/test_notes.ts','tests/test_portable_core.ts',...(process.platform==='darwin'?[]:['tests/test_browser.ts'])]],['standalone release',['--test','tests/test_release.ts']],['native host',['--test','tests/test_native_hosts.ts']]] as const;
let failed=false;const report=['# Test report','','Commit: '+(process.env.GITHUB_SHA??'local'),'Node: '+process.version+' / '+process.platform,''];
for(const [name,args] of steps){const start=Date.now();const r=spawnSync(process.execPath,[...args],{encoding:'utf8',maxBuffer:32*1024*1024});const ok=r.status===0;failed||=!ok;const output=(r.stdout??'')+(r.stderr??'')+(r.error?.message??'');console.log(output);report.push('## '+name+' — '+(ok?'PASS':'FAIL')+' ('+(Date.now()-start)+' ms)','', '~~~text',output,'~~~','');}
report.splice(1,0,'','Overall: '+(failed?'FAIL':'PASS'));writeFileSync('test_report.md',report.join('\n'));process.exitCode=failed?1:0;
