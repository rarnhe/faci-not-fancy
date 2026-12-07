import test from 'node:test';
import assert from 'node:assert/strict';
import {PageLifecycle,PAGE_STARTUP_MS,PAGE_TIMEOUT_MS,PAGE_CLOSE_GRACE_MS} from '../src/core/lifecycle.ts';
import {createCoreApplication} from '../src/core/application.ts';
import {createNodeFilePort} from '../src/adapters/node-fs.ts';
import {createNodeXmlPort} from '../src/adapters/node-xml.ts';
import {utf8} from '../src/shared/binary.ts';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const a='aaaaaaaaaaaaaaaa',b='bbbbbbbbbbbbbbbb';
const event=(id:string,seq:number,event:'heartbeat'|'close'='heartbeat')=>({id,seq,event});

test('lifecycle starts at readiness, waits 60 seconds for first page and supports permanent mode',()=>{
 const l=new PageLifecycle(true);assert.equal(l.shouldStop(100000),false);
 l.start(100000);assert.equal(l.shouldStop(100000+PAGE_STARTUP_MS-1),false);assert.equal(l.shouldStop(100000+PAGE_STARTUP_MS),true);
 const permanent=new PageLifecycle(false);permanent.start(0);permanent.receive(event(a,1),10);permanent.receive(event(a,2,'close'),20);assert.equal(permanent.shouldStop(1e9),false);
});
test('last page close gives 3 seconds; refresh, other tabs, stale packets and BFCache resume are safe',()=>{
 const l=new PageLifecycle(true);l.start(0);
 l.receive(event(a,1),10);l.receive(event(b,1),20);
 l.receive(event(a,2,'close'),30);assert.equal(l.shouldStop(4000),false);
 l.receive(event(b,2,'close'),5000);assert.equal(l.shouldStop(5000+PAGE_CLOSE_GRACE_MS-1),false);
 // F5 creates a fresh document ID. Delayed prior heartbeat cannot resurrect old page.
 l.receive(event(a,1),6000);l.receive(event(b,3),6500);assert.equal(l.shouldStop(9000),false);
 l.receive(event(b,4,'close'),10000);l.receive(event(b,3),11000);
 assert.equal(l.shouldStop(12999),false);assert.equal(l.shouldStop(13000),true);
});
test('heartbeats extend the lease; hidden pages tolerate one-minute throttling; crash expires after 120 seconds',()=>{
 const l=new PageLifecycle(true);l.start(0);
 l.receive(event(a,1),10);l.receive(event(a,2),60010);
 assert.equal(l.shouldStop(120010),false);assert.equal(l.shouldStop(60010+PAGE_TIMEOUT_MS-1),false);
 assert.equal(l.shouldStop(60010+PAGE_TIMEOUT_MS),true);
 const multiple=new PageLifecycle(true);multiple.start(0);multiple.receive(event(a,1),1);multiple.receive(event(b,1),60000);
 assert.equal(multiple.shouldStop(120001),false);assert.equal(multiple.shouldStop(180000),true);
});
test('close overtaking registration cannot resurrect the document, invalid messages do not keep host alive',()=>{
 const l=new PageLifecycle(true);l.start(0);l.receive(event(a,2,'close'),10);l.receive(event(a,1),20);
 assert.equal(l.receive({id:'__proto__',seq:1,event:'heartbeat'},30),false);
 assert.equal(l.receive({id:a,seq:0,event:'heartbeat'},40),false);
 assert.equal(l.shouldStop(3010),true);
});
test('page lifecycle HTTP endpoint rejects cross-origin, non-JSON, invalid and oversized messages',()=>{
 const root=mkdtempSync(join(tmpdir(),'faci-lifecycle-api-'));
 try{
  const l=new PageLifecycle(true);l.start(Date.now());const app=createCoreApplication(root,createNodeFilePort(),createNodeXmlPort(),{script:''},l);
  const send=(body:unknown,origin='http://127.0.0.1:8888',type='application/json')=>app.handle({method:'POST',url:'/viewer/page-lifecycle',headers:{host:'127.0.0.1:8888',origin,'content-type':type},body:utf8(JSON.stringify(body))});
  assert.equal(send(event(a,1),'https://example.com').status,403);
  assert.equal(send(event(a,1),undefined,'text/plain').status,415);
  assert.equal(send({id:'bad',seq:1,event:'heartbeat'}).status,400);
  assert.equal(send({id:'a'.repeat(3000),seq:1,event:'heartbeat'}).status,400);
  assert.equal(send(event(a,1)).status,200);
  assert.equal(send(event(a,2,'close')).status,200);
 }finally{rmSync(root,{recursive:true,force:true});}
});
