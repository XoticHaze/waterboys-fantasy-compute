import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runOneTurn,FIXTURE_BLOB,FIXED_MODEL} from './one-turn.mjs';
import {makeCheckpoint,reserveTurn,commitTurn,holdProviderTurn,confirmDispatch} from './durable-session.mjs';
const f=JSON.parse(readFileSync(new URL('./fixture.json',import.meta.url)));
const identity={mission_id:'fictional-expiry',fixture_blob:FIXTURE_BLOB,controller_blob:'b'.repeat(40),deadline:1500,max_attempts:8};
const hash=d=>{const b=Buffer.from(JSON.stringify(d));return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
function harness({finished=1004,rateLimit=false,conflict=false}={}){
 let d=makeCheckpoint(f,identity,1000),calls=0,writes=0;
 const store={read:async()=>({document:structuredClone(d),blob_sha:hash(d)}),
  compareAndSet:async(sha,next)=>{
   if(sha!==hash(d)||(conflict&&writes===1))return {status:'conflict'};
   d=structuredClone(next);writes++;return {status:'written',blob_sha:hash(d),commit_sha:'c'.repeat(40)};
  }};
 return {store,calls:()=>calls,invoke:()=>runOneTurn({f,identity,store,now:1001,leaseSeconds:3,
   reserveTurn,commitTurn,holdProviderTurn,routeAdmitted:async()=>true,budgetAdmitted:async()=>true,
   confirmDispatch,preDispatchNow:async()=>1002,postTurnNow:async()=>finished,serviceTurn:async({selector})=>{
    calls++;return {schema:'commandcenter.nvidia.j11_candidate_turn.v1',...selector,model:FIXED_MODEL,
     status:rateLimit?'rate_limited':'candidate_unexecuted',http_status:rateLimit?429:200,
     action:rateLimit?null:{kind:'yield'},private_input_used:false,model_action_executed:false,
     production_admitted:false,provider_attempt_upper_bound:1,elapsed_ms:2000,prompt_tokens:null,completion_tokens:null};
   }})};
}
function verifyReceipt(result,rateLimit){
 if(!rateLimit){assert.equal(result.receipt,null);return;}
 assert.deepEqual(result.receipt,{model:FIXED_MODEL,task_id:'A',provider_status:'rate_limited',
  http_status:429,prompt_tokens:null,completion_tokens:null,elapsed_ms:2000,
  provider_attempt_upper_bound:1,private_input_used:false,production_admitted:false});
 assert.equal(result.stop_this_pass,true);
 assert.equal(result.provider_calls,1);
 assert.equal(result.accepted_tasks,null);
}
for(const rateLimit of [false,true])test('exact lease deadline reconciles once without replay, 429='+rateLimit,async()=>{
 const h=harness({rateLimit}), result=await h.invoke();
 assert.equal(result.status,'expired_attempt_reconciled');
 verifyReceipt(result,rateLimit);assert.equal(result.accepted_tasks,null);assert.equal(h.calls(),1);
 const r=await h.store.read(),s=r.document.state;
 assert.equal(s.pending,null);assert.equal(s.stopped,false);assert.equal(s.reserved,1);
 assert.deepEqual(s.events.map(e=>e.type),['RESERVED','UNCERTAIN_ATTEMPT']);
 assert.equal(result.checkpoint_blob_sha,r.blob_sha);
 const duplicate=await commitTurn({f,identity,store:h.store,attempt:result.attempt,action:{kind:'yield'},now:1005});
 assert.equal(duplicate.status,'already_terminal');assert.equal((await h.store.read()).blob_sha,r.blob_sha);
 const next=await reserveTurn({f,identity,store:h.store,now:1005,admission:async()=>true});
 assert.equal(next.status,'reserved');assert.notEqual(next.request.attempt,result.attempt);
 assert.notEqual(next.request.task,s.events[0].task);assert.equal(h.calls(),1);
});
test('on-time result preserves normal checkpoint',async()=>{
 const h=harness({finished:1003}),result=await h.invoke();
 assert.equal(result.status,'checkpoint_committed');assert.equal(h.calls(),1);
 assert.equal((await h.store.read()).document.state.events.at(-1).type,'YIELD');
});
for(const rateLimit of [false,true])test('write conflict does not claim reconciled, 429='+rateLimit,async()=>{
 const h=harness({conflict:true,rateLimit}),result=await h.invoke();
 assert.equal(result.status,'revision_conflict');verifyReceipt(result,rateLimit);assert.equal(result.checkpoint_blob_sha,null);assert.equal(result.checkpoint_commit_sha,null);assert.equal(h.calls(),1);
 assert.equal((await h.store.read()).document.state.events.length,1);
});
