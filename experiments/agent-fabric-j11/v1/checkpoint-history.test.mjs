import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {makeCheckpoint,verifyCheckpoint,reserveTurn,observeSession} from './durable-session.mjs';
import {runOneTurn,FIXTURE_BLOB} from './one-turn.mjs';
import {nextTurn,acceptTurn} from './session.mjs';

const f=JSON.parse(readFileSync(new URL('./fixture.json',import.meta.url)));
const archived=JSON.parse(readFileSync(new URL('./checkpoints/github-cas-control-20261125.json',import.meta.url)));
const identity={mission_id:'checkpoint-history-fixture',fixture_blob:FIXTURE_BLOB,
  controller_blob:'b'.repeat(40),deadline:1100,max_attempts:20};

function recoveredState(){
 let d=makeCheckpoint(f,identity,1000);
 for(let i=0;i<8;i++){
   const turn=nextTurn(f,d.state,1001+i*2,2);
   const src=f.tasks.find(t=>t.id===turn.request.task);
   const evidence=src.gold.evidence;
   const route=src.routes.find(r=>evidence.includes(r.record.id));
   const action=(i!==7)?{kind:'read',route:route.id}:{kind:'submit',evidence,state:src.gold.state};
   d.state=acceptTurn(f,turn.state,turn.request.attempt,action,1002+i*2);
 }
 return d;
}

test('read back earlier parent and newly generated real controller history without migration',()=>{
 assert.equal(verifyCheckpoint(f,archived,archived.identity).state.revision,4);
 const d=recoveredState();
 assert.equal(verifyCheckpoint(f,d,identity).state.tasks[0].accepted.state,f.tasks[0].gold.state);
});
test('damaged checkpoint stops before any persistence or dispatch; nothing is reconstructed from summary',async()=>{
 const d=recoveredState();
 d.state.tasks[0].visits++;
 d.state.tasks[1].visits--;
 let writes=0;
 const store={read:async()=>({blob_sha:'b'.repeat(40),document:structuredClone(d)}),
   compareAndSet:async()=>{writes++;throw Error('should not write');}};
 await assert.rejects(reserveTurn({f,identity,store,now:1060,admission:async()=>true}),/history_task_visits/);
 await assert.rejects(observeSession({f,identity,store,now:1060}),/history_task_visits/);
 assert.equal(writes,0);
});

test('existing controller entry point reports a typed stop with zero provider calls',async()=>{
 const d=recoveredState();
 d.state.revision++;
 let calls=0,writes=0;
 const store={read:async()=>({blob_sha:'b'.repeat(40),document:structuredClone(d)}),
   compareAndSet:async()=>{writes++;throw Error('should not write');}};
 const outcome=await runOneTurn({f,identity,store,now:1060,
   routeAdmitted:async()=>true,budgetAdmitted:async()=>true,postTurnNow:async()=>1061,
   reserveTurn,commitTurn:async()=>{throw Error('unexpected terminal');},
   serviceTurn:async()=>{calls++;throw Error('unexpected dispatch');}});
 assert.equal(outcome.status,'reservation_indeterminate_reconcile');
 assert.equal(outcome.stop_this_pass,true);assert.equal(outcome.provider_calls,0);
 assert.equal(outcome.accepted_tasks,null);assert.equal(outcome.receipt,null);
 assert.equal(writes,0);assert.equal(calls,0);
});

const damaged=[
 ['revision mismatch',d=>d.state.revision++,/history_revision/],
 ['observation missing event',d=>{d.state.events[1].type='YIELD';delete d.state.events[1].evidence;},/history_accept_before_read|history_task_observations/],
 ['stop flag disagrees with events',d=>{d.state.stopped=true},/history_stop/],
 ['ordinary event has unrelated field',d=>{d.state.events[0].reason='fixture filler';},/history_event_fields/],
 ['historical single-lease sequence corrupted',d=>{[d.state.events[1],d.state.events[2]]=[d.state.events[2],d.state.events[1]];},/history_overlapping_lease/],
 ['evidence is not the emitted task read',d=>{d.state.events[1].evidence='A-unmatched';},/history_read_evidence/],
];
for(const [label,change,reason] of damaged)test(label,()=>{
 const d=recoveredState();change(d);assert.throws(()=>verifyCheckpoint(f,d,identity),reason);
});
