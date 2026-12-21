// Resume the existing J11 checkpoint; no provider auth, daemon, or queue is created here.
// The host must authenticate the CommandCenter record and supply its existing CAS/store and Service Binding.
import {makeCheckpoint, verifyCheckpoint, reserveTurn, confirmDispatch, commitTurn, holdProviderTurn} from './durable-session.mjs';
import {nextTurn, acceptTurn} from './session.mjs';
import {candidateSelector,admitProviderReply,RELEASE_EVIDENCE_BLOB} from './one-turn.mjs';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const require=(ok,why)=>{if(!ok)throw new Error(why);};
const status=(state,extra={})=>({state,...extra});
const validBlob=x=>typeof x==='string'&&/^[0-9a-f]{40}$/.test(x);
const fixtureSchema='agent-fabric.j11.public-release-evidence.v1';
const observed=['release','assignment'];
const selector={fixture_blob:RELEASE_EVIDENCE_BLOB,task_id:'H',observed_routes:observed};
const transportClasses=new Set(['loopback_unreachable','loopback_invalid_type','loopback_invalid_length','loopback_body_unreadable','loopback_parse_failed','local_route_unavailable','j11_replay_denied','j11_selector_rejected','private_binding_unavailable','j11_service_transport_unknown','j11_service_result_invalid','j11_service_result_untrusted','loopback_unrecognized_rejection','j11_upstream_selector_rejected','j11_upstream_route_unavailable','j11_upstream_result_rejected','j11_upstream_diagnostic_not_admitted','j11_upstream_binding_unavailable','j11_upstream_secret_unavailable','j11_upstream_adapter_unavailable']);
const trustedTypes=['candidate_unexecuted','provider_unavailable','rate_limited','format_or_boundary_rejected'];
export async function advanceReleaseAssignment({phase,fixture:f,identity,store,clock,authorize,serviceTurn}){
 require(f?.schema===fixtureSchema&&identity.fixture_blob===RELEASE_EVIDENCE_BLOB&&identity.max_attempts===3,'wrong release assignment');
 require(typeof clock==='function'&&typeof authorize==='function'&&await authorize(identity,phase)===true,'CommandCenter assignment not admitted');
 const now=await clock();
 require(Number.isSafeInteger(now),'invalid clock');
 const snapshot=await store.read();
 if(phase==='intake'){
   if(snapshot){verifyCheckpoint(f,snapshot.document,identity);return status('existing');}
   const d=makeCheckpoint(f,identity,now);
   for(const route of observed){
     const r=nextTurn(f,d.state,now,600);
     d.state=acceptTurn(f,r.state,r.request.attempt,{kind:'read',route},now);
   }
   const saved=await store.compareAndSet(null,d);
   const actual=await store.read();
   require(saved.status==='written'&&actual?.blob_sha===saved.blob_sha&&equal(actual.document,d),'intake CAS not confirmed');
   return status('assignment_saved',{mission_id:identity.mission_id,revision:d.state.revision});
 }
 require(validBlob(snapshot?.blob_sha),'missing admitted checkpoint');
 const before=snapshot.document;
 verifyCheckpoint(f,before,identity);
 const terminal=before.state.events.find(e=>e.attempt===identity.mission_id+':3'&&e.type!=='RESERVED');
 const receipt=before.provider_receipt;
 function validateReceipt(){
   require(receipt?.attempt===identity.mission_id+':3'&&Number.isSafeInteger(receipt.observed_at),'receipt identity mismatch');
   admitProviderReply(receipt.reply,selector,f);
   require(trustedTypes.includes(receipt.reply.status),'indeterminate provider reply');
 }
 if(terminal){
   if(terminal.type!=='UNCERTAIN_ATTEMPT')validateReceipt();
   return status('done',{mission_id:identity.mission_id,terminal:terminal.type,result:before.state.tasks[0].accepted,revision:before.state.revision});
 }
 if(phase==='provider'){
   if(receipt){validateReceipt();return status('candidate_already_durable');}
   if(before.state.pending)return status('provider_in_flight_or_indeterminate_no_replay');
   require(typeof serviceTurn==='function'&&before.state.revision===4,'invalid provider stage');
   const r=await reserveTurn({f,identity,store,now,leaseSeconds:600,admission:()=>true});
   if(r.status!=='reserved')return status(r.status);
   const permit=await confirmDispatch({f,identity,store,attempt:r.request.attempt,task:'H',reservationBlob:r.blob_sha,notBefore:now,readNow:clock});
   if(!permit.dispatch)return status(permit.status);
   const current=await store.read();
   require(current?.blob_sha===r.blob_sha&&equal(candidateSelector(f,identity,r),selector),'reservation changed');
   let normalized,validated;
   try{normalized=await serviceTurn({selector,attempt:r.request.attempt});}
   catch(err){return status('provider_indeterminate_no_replay',{failure_class:transportClasses.has(err?.code)?err.code:'service_turn_failed'});}
   try{validated=admitProviderReply(normalized,selector,f);}
   catch{return status('provider_indeterminate_no_replay',{failure_class:'provider_envelope_rejected'});}
   if(!trustedTypes.includes(validated.status))return status('provider_indeterminate_no_replay',{
     failure_class:'provider_transport_or_decode_failure',provider_http_status:validated.http_status});
   // Retain only the validated normalized fields, not arbitrary properties or raw text.
   const {schema,fixture_blob,task_id,observed_routes,model,status:providerStatus,http_status,provider_attempt_upper_bound,prompt_tokens,completion_tokens,elapsed_ms,action,private_input_used,model_action_executed,production_admitted}=validated;
   const reply={schema,fixture_blob,task_id,observed_routes,model,status:providerStatus,http_status,provider_attempt_upper_bound,prompt_tokens,completion_tokens,elapsed_ms,action,private_input_used,model_action_executed,production_admitted};
   const observed_at=await clock();
   require(Number.isSafeInteger(observed_at)&&observed_at>=permit.now&&observed_at<current.document.state.pending.expires,'expired candidate, no replay');
   const wanted={...current.document,provider_receipt:{attempt:r.request.attempt,observed_at,reply}};
   const saved=await store.compareAndSet(r.blob_sha,wanted);
   const checked=await store.read();
   require(saved.status==='written'&&checked?.blob_sha===saved.blob_sha&&equal(checked.document,wanted),'candidate CAS not confirmed, do not replay');
   return status('candidate_saved',{attempt:r.request.attempt});
 }
 if(phase==='reconcile'){
   // A no-provider recovery entry, never a dispatch or a replacement attempt.
   const pending=before.state.pending;
   if(receipt || pending?.id!==identity.mission_id+':3' || now<pending.expires)
     return status('reconciliation_not_eligible');
   const outcome=await commitTurn({f,identity,store,attempt:pending.id,action:null,now});
   if(!['expired_attempt_reconciled','already_terminal'].includes(outcome.status))
     return status('reconciliation_indeterminate');
   const after=(await store.read()).document;
   verifyCheckpoint(f,after,identity);
   const e=after.state.events.at(-1);
   require(after.state.pending===null&&e?.type==='UNCERTAIN_ATTEMPT'&&e.attempt===pending.id,'uncertain terminal not verified');
   return status('done',{mission_id:identity.mission_id,terminal:e.type,revision:after.state.revision});
 }
 require(phase==='finish','unknown phase');
 if(!receipt)return status('no_durable_candidate_no_replay');
 validateReceipt();
 require(before.state.pending?.id===receipt.attempt&&now>=receipt.observed_at,'receipt no longer belongs to this lease');
 const evt={f,identity,store,now,attempt:receipt.attempt};
 const reply=receipt.reply;
 const outcome=reply.status==='provider_unavailable'||reply.status==='rate_limited'
   ? await holdProviderTurn({...evt,reason:reply.status})
   : await commitTurn({...evt,action:reply.action??{kind:'yield'}});
 const after=(await store.read()).document;
 verifyCheckpoint(f,after,identity);
 return status(after.state.events.find(e=>e.attempt===receipt.attempt&&e.type!=='RESERVED')?'done':outcome.status,{
   mission_id:identity.mission_id,terminal:after.state.events.find(e=>e.attempt===receipt.attempt&&e.type!=='RESERVED')?.type,
   result:after.state.tasks[0].accepted,revision:after.state.revision});
}
