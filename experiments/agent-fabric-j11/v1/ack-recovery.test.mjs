import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {makeCheckpoint,reserveTurn,commitTurn,holdProviderTurn,confirmDispatch} from './durable-session.mjs';
import {runOneTurn,FIXTURE_BLOB,FIXED_MODEL} from './one-turn.mjs';
const f=JSON.parse(await readFile(new URL('./fixture.json',import.meta.url),'utf8'));
const identity={mission_id:'disk-ack-fixture',fixture_blob:FIXTURE_BLOB,controller_blob:'1'.repeat(40),deadline:1200,max_attempts:5};
function id(s){return createHash('sha1').update(s).digest('hex');} // test storage identities, not a trust/crypto implementation.
async function harness(t, fault){
 const dir=await mkdtemp(join(tmpdir(),'j11-ack-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'checkpoint.json');const read=()=>readFile(file,'utf8').then(JSON.parse);
 const doc=makeCheckpoint(f,identity,1000), initial=id(JSON.stringify(doc));
 await writeFile(file,JSON.stringify({document:doc,blob_sha:initial,commit_sha:id('origin')}));
 let calls=0, writes=0, reads=0;
 const store={
   read:async()=>{reads++;return read();},
   compareAndSet:async(p,document)=>{
    calls++;const now=await read();if(now.blob_sha!==p)return {status:'conflict'};
    const selected=fault==='reservation-ack'&&calls===1||fault!=='reservation-ack'&&calls===2;
    if(selected&&fault==='before-write')throw Error('ack lost without write');
    if(selected&&fault==='conflict')return {status:'conflict'};
    const value={document,blob_sha:id(JSON.stringify(document)),commit_sha:id(p+JSON.stringify(document)),parent_blob_sha:p};
    if(selected&&fault==='unbound-parent')value.parent_blob_sha='f'.repeat(40);
    if(selected&&fault==='wrong-terminal'){
     const e=document.state.events.at(-1); e.type='YIELD';delete e.evidence;
     document.state.tasks.find(x=>x.id===e.task).observations=[];
     value.blob_sha=id(JSON.stringify(document));
     value.commit_sha=id(p+JSON.stringify(document));
    }
    if(selected&&fault==='no-commit')delete value.commit_sha;
    await writeFile(file+'.tmp',JSON.stringify(value));await rename(file+'.tmp',file);writes++;
    if(selected)throw Error('mutation completed, response lost');
    return {status:'written',blob_sha:value.blob_sha,commit_sha:value.commit_sha};
 }};
 return {store, independent:read, stats:()=>({calls,writes,reads})};
}
const route=f.tasks[0].routes[0].id;
function config(h,{providerHold=false,throwCommit=false}={}) {
 let providerCalls=0;
 const args={f,identity,store:h.store,now:1000,leaseSeconds:55,routeAdmitted:async()=>true,budgetAdmitted:async()=>true,
   reserveTurn,commitTurn:throwCommit?async()=>{throw Error('checkpoint adapter unreachable');}:commitTurn,holdProviderTurn,
   confirmDispatch,preDispatchNow:async()=>1001,postTurnNow:async()=>1002,
   serviceTurn:async({selector})=>{providerCalls++;return {schema:'commandcenter.nvidia.j11_candidate_turn.v1',fixture_blob:FIXTURE_BLOB,model:FIXED_MODEL,task_id:selector.task_id,observed_routes:selector.observed_routes,status:providerHold?'rate_limited':'candidate_unexecuted',http_status:providerHold?429:200,elapsed_ms:999,prompt_tokens:null,completion_tokens:null,action:providerHold?null:{kind:'read',route},private_input_used:false,model_action_executed:false,production_admitted:false,provider_attempt_upper_bound:1};}};
 return {args,count:()=>providerCalls};
}
test('lost post-provider write acknowledgement recovers that exact durable revision', async t=>{
 const h=await harness(t,'terminal-ack'), {args,count}=config(h);
 const out=await runOneTurn(args), disk=await h.independent();
 assert.equal(out.status,'checkpoint_committed');
 assert.equal(out.receipt.checkpoint_write_reconciled,true);
 assert.equal(out.receipt.checkpoint_blob_sha,disk.blob_sha);
 assert.equal(out.checkpoint_commit_sha,disk.commit_sha);
 assert.equal(disk.document.state.events.at(-1).type,'READ');
 assert.equal(disk.document.state.reserved,1);assert.equal(out.accepted_tasks,0);
 assert.equal(count(),1);assert.equal(h.stats().calls,2);
});
test('readback never accepts old, unbound, missing-commit, or different transition',async t=>{
 for(const fault of ['before-write','unbound-parent','wrong-terminal','no-commit','conflict']){
  const h=await harness(t,fault),{args,count}=config(h);
  const result=await runOneTurn(args),s=h.stats();
  assert.equal(result.receipt,null,fault);assert.equal(result.accepted_tasks,null);
  assert.equal(result.stop_this_pass,true);assert.equal(count(),1);assert.equal(s.calls,2);
  if(fault==='conflict')assert.equal(result.status,'revision_conflict');
 }
});
test('lost reservation acknowledgement never dispatches or retries',async t=>{
 const h=await harness(t,'reservation-ack'), {args,count}=config(h);
 const result=await runOneTurn(args);
 assert.equal(result.status,'indeterminate_reconcile');assert.equal(result.provider_calls,0);assert.equal(count(),0);
 assert.deepEqual([h.stats().calls,h.stats().writes],[1,1]);
});
test('a lost hold write is terminal if exact and never accepts an inference action',async t=>{
 const h=await harness(t,'terminal-ack'), {args,count}=config(h,{providerHold:true});
 const result=await runOneTurn(args),disk=await h.independent();
 assert.equal(result.status,'provider_held');assert.equal(result.checkpoint_write_reconciled,true);
 // A definite 429 retains only the authenticated bounded provider-attempt
 // metadata, never a model action or accepted task.
 assert.deepEqual(result.receipt,{model:FIXED_MODEL,task_id:disk.document.state.events[0].task,
   provider_status:'rate_limited',http_status:429,prompt_tokens:null,completion_tokens:null,
   elapsed_ms:999,provider_attempt_upper_bound:1,private_input_used:false,production_admitted:false});
 assert.equal(result.accepted_tasks,null);assert.equal(result.stop_this_pass,true);
 assert.equal(result.checkpoint_blob_sha,disk.blob_sha);
 assert.equal(disk.document.state.stopped,true);assert.equal(count(),1);assert.equal(h.stats().calls,2);
});
test('throwing checkpoint callback exposes stopped indeterminate outcome with consumed call',async t=>{
 const h=await harness(t,'unused'),{args,count}=config(h,{throwCommit:true});
 const result=await runOneTurn(args);
 assert.equal(result.status,'commit_indeterminate_reconcile');
 assert.equal(result.receipt,null);assert.equal(result.provider_calls,1);assert.equal(result.stop_this_pass,true);
 assert.equal(count(),1);assert.equal(h.stats().calls,1);
 assert.equal((await h.independent()).document.state.pending.id,identity.mission_id+':1');
});
