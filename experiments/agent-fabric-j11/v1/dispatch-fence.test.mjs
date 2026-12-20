import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {runOneTurn,FIXTURE_BLOB,FIXED_MODEL} from './one-turn.mjs';
import * as d from './durable-session.mjs';
const f=JSON.parse(readFileSync(new URL('./fixture.json', import.meta.url)));
const identity={mission_id:'fictional-pre-dispatch',fixture_blob:FIXTURE_BLOB,controller_blob:'2d86d46e91c1fb13f2d7e6db708f2866e8de64b2',deadline:1050,max_attempts:4};
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,40);
function h({clock=1003,postClock=1004,turnTime=3,cancelBeforeGuard=false,injectedFailure=false,loseReadback=false}={}){
 let current=d.makeCheckpoint(f,identity,1000), calls=0,writes=0,readCount=0;
 const store={read:async()=>{readCount++;if(loseReadback&&readCount===3)throw Error('synthetic loss');return {document:structuredClone(current),blob_sha:sha(current)}},
 compareAndSet:async(old,next)=>{if(old!==sha(current))return {status:'conflict'};current=structuredClone(next);writes++;return {status:'written',blob_sha:sha(current),commit_sha:'c'.repeat(40)}}};
 const ordered=[];
 const opts={f,identity,store,now:1001,leaseSeconds:turnTime,
 routeAdmitted:async()=>true,budgetAdmitted:async()=>true,holdProviderTurn:d.holdProviderTurn,
 reserveTurn:async x=>{const r=await d.reserveTurn(x);if(cancelBeforeGuard)await d.commitTurn({f,identity,store,now:1002,attempt:r.request.attempt,action:{kind:'yield'}});return r},
 commitTurn:d.commitTurn,confirmDispatch:async x=>{ordered.push('guard');if(injectedFailure)throw Error('synthetic fence failure');return d.confirmDispatch(x)},
 preDispatchNow:async()=>{ordered.push('clock');if(clock==='throw')throw Error('synthetic time failure');return clock},
 postTurnNow:async()=>postClock,serviceTurn:async ({selector})=>{ordered.push('provider');calls++;return {schema:'commandcenter.nvidia.j11_candidate_turn.v1',...selector,model:FIXED_MODEL,status:'candidate_unexecuted',http_status:200,action:{kind:'yield'},private_input_used:false,model_action_executed:false,production_admitted:false,provider_attempt_upper_bound:1,elapsed_ms:1,prompt_tokens:null,completion_tokens:null}}};
 return {invoke:()=>runOneTurn(opts),calls:()=>calls,writes:()=>writes,state:()=>current.state,ordered};
}

test('CAS and independent readback finish at lease deadline: no outbound turn and no second reservation', async()=>{
 const x=h({clock:1004,postClock:1005});
 const r=await x.invoke();
 assert.equal(x.calls(),0,'provider invoked after lease expired during admission/readback');
 assert.equal(r.status,'pre_dispatch_expired_reconciled');
 assert.equal(r.provider_calls,0);assert.equal(x.state().reserved,1);
 assert.equal(x.state().events.filter(e=>e.type==='UNCERTAIN_ATTEMPT').length,1);
 assert.equal(x.state().pending,null);assert.equal(x.writes(),2);
});
test('intervening CAS terminal rejects the stale same-ID reservation',async()=>{
 const x=h({cancelBeforeGuard:true});const r=await x.invoke();
 assert.equal(x.calls(),0,'external request started from a superseded reservation');
 assert.equal(r.status,'pre_dispatch_reservation_changed');
 assert.equal(x.state().reserved,1);assert.equal(x.state().events.at(-1).type,'YIELD');
});
test('ambiguous fence read or regressed/missing clock make no outbound call and keep budget reserved',async()=>{
 for(const extra of [{clock:1000},{clock:'throw'},{injectedFailure:true},{loseReadback:true}]){
   const x=h(extra);const r=await x.invoke();
   assert.equal(x.calls(),0);
   assert.equal(r.status,'pre_dispatch_indeterminate_reconcile');assert.equal(x.state().reserved,1);
   assert.ok(x.state().pending);assert.equal(x.writes(),1);
 }
});
test('strictly live preflight checks time after read and a single good candidate still commits',async()=>{
 const x=h({clock:1002,postClock:1003});const r=await x.invoke();
 assert.equal(x.calls(),1);assert.equal(r.status,'checkpoint_committed');
 assert.deepEqual(x.ordered,['guard','clock','provider']);assert.equal(x.state().reserved,1);assert.equal(x.state().events.at(-1).type,'YIELD');
});
test('post-provider clock older than actual dispatch cannot commit',async()=>{
 const x=h({clock:1003,postClock:1002,turnTime:20});const r=await x.invoke();
 assert.equal(x.calls(),1);assert.equal(r.status,'post_turn_clock_unavailable_reconcile');assert.equal(x.writes(),1);
});
