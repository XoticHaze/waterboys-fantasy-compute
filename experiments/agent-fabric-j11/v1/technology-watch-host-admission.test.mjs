import test from 'node:test';
import assert from 'node:assert/strict';
import {R3,TECH,chooseRoute,checkTechIntent} from './technology-watch-host-admission.mjs';
const before={[R3]:200,[TECH]:404},after={[R3]:200,[TECH]:200};
test('historical R3 marker cannot replay when a new tech marker is present',()=>assert.equal(chooseRoute(before,after),'technology-watch'));
test('only fresh historical marker selects R3',()=>assert.equal(chooseRoute({[R3]:404,[TECH]:404},{[R3]:200,[TECH]:404}),'r3'));
test('no fresh marker or dual fresh markers are rejected',()=>{
 assert.throws(()=>chooseRoute(after,after));
 assert.throws(()=>chooseRoute({[R3]:404,[TECH]:404},after));
});
test('non-authoritative marker read is rejected',()=>assert.throws(()=>chooseRoute({...before,[TECH]:403},after)));
test('unapproved CC commit cannot be self-issued by arbitrary marker',()=>assert.throws(()=>checkTechIntent({cc_assignment_commit:'a'.repeat(40)},null,1000),/independent exact CC/));
test('exact separately approved CC marker still requires the exact fixed workload',()=>{
 const g={schema:'commandcenter.j11.monitored_technology_watch_context.v1',mission_id:'cc-technology-watch-context-20261222',cc_assignment_commit:'a'.repeat(40),
 fixture_blob:'5bb989cb1379416f964e92c921e851fe9baa6ce0',controller_blob:'93029ee7adb2b205b6d73e9f2402cf9ce0351d5d',source_worker_sha:'bad3244a9e0e9b450168345a614e51e63bafae7f',source_release_controller_sha:'b'.repeat(40),source_release_run:42,max_provider_calls:2,deadline:1010};
 assert.doesNotThrow(()=>checkTechIntent(g,g.cc_assignment_commit,1000));
 for(const bad of [{...g,max_provider_calls:3},{...g,deadline:3001},{...g,deadline:1000},{...g,source_worker_sha:'c'.repeat(40)},{...g,x:1}])
  assert.throws(()=>checkTechIntent(bad,g.cc_assignment_commit,1000));
 assert.throws(()=>checkTechIntent(g,'b'.repeat(40),1000));
});
