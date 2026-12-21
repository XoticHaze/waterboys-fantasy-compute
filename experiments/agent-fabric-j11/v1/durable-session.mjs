// Durable controller seam for existing CommandCenter checkpoint ownership.
// No credentials, network transport, provider activation, or generic prompt proxy.
// The owner supplies fixed-path read/CAS, current trusted clock, and an admitted
// typed executor. This module never treats a review-workspace claim as execution authority.
import {newSession,nextTurn,acceptTurn,report} from "./session.mjs";
const SHA=/^[a-f0-9]{40}$/;
const ID=/^[a-zA-Z0-9_-]{1,80}$/;
function need(ok,why){if(!ok)throw Error(why);}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const clone=x=>JSON.parse(JSON.stringify(x));
const keys=(x,k)=>{const want=k.split(",");return x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===want.length&&want.every(key=>Object.hasOwn(x,key));};
export function makeCheckpoint(f,identity,now){
 need(keys(identity,"mission_id,fixture_blob,controller_blob,deadline,max_attempts")&&ID.test(identity.mission_id)&&SHA.test(identity.fixture_blob)&&SHA.test(identity.controller_blob),"identity");
 need(Number.isSafeInteger(now)&&Number.isSafeInteger(identity.deadline)&&identity.deadline>now&&identity.deadline-now<=18000&&Number.isSafeInteger(identity.max_attempts)&&identity.max_attempts>=1&&identity.max_attempts<=1000,"session_bounds");
 return {schema:"agent-fabric.j11.durable_checkpoint.v1",identity:clone(identity),state:newSession(f,identity.mission_id,identity.max_attempts,identity.deadline)};
}
export function verifyCheckpoint(f,d,identity){
 need((keys(d,"schema,identity,state")||
   (f.schema==="agent-fabric.j11.public-release-evidence.v1"&&keys(d,"schema,identity,state,provider_receipt")))&&d.schema==="agent-fabric.j11.durable_checkpoint.v1"&&eq(d.identity,identity),"checkpoint_identity");
 const s=d.state;
 need(s?.schema==="agent-fabric.j11.checkpoint.v1"&&s.session_id===identity.mission_id&&s.deadline===identity.deadline&&s.max_attempts===identity.max_attempts&&Number.isSafeInteger(s.revision)&&s.revision>=0&&Number.isSafeInteger(s.reserved)&&s.reserved>=0&&s.reserved<=s.max_attempts&&Array.isArray(s.tasks)&&Array.isArray(s.events)&&typeof s.stopped==="boolean","checkpoint_shape");
 need(s.tasks.length===f.tasks.length&&s.tasks.every((t,i)=>t.id===f.tasks[i].id&&Number.isSafeInteger(t.visits)&&t.visits>=0&&Array.isArray(t.observations)),"task_identity");
 // Rebuild materialized progress from the immutable turn history. Historical
 // checkpoint schema and event definitions are unchanged. Do not infer
 // observations or completions exclusively from the recovered summary.
 need(s.revision===s.events.length&&s.events.length<=s.max_attempts*2,
   "history_revision");
 const journal=new Map(f.tasks.map(t=>[t.id,{source:t,visits:0,observations:[],accepted:null}]));
 let open=null,serial=0,stopped=false;
 for(const e of s.events){
  need(e&&typeof e.attempt==="string"&&journal.has(e.task),"event_identity");
  const task=journal.get(e.task);
  need(!stopped,"history_event_after_stop");
  if(e.type==="RESERVED"){
   need(keys(e,"type,attempt,task"),"history_event_fields");
   need(open===null,"history_overlapping_lease");
   need(e.attempt===s.session_id+":"+(++serial)&&task.accepted===null,"reservation_replay");
   open=e;task.visits++;
   continue;
  }
  need(['READ','ACCEPTED','REJECTED','BOUNDARY_VIOLATION','DUPLICATE_READ',
     'UNBOUND_EVIDENCE','WRONG_DISPOSITION','YIELD','UNCERTAIN_ATTEMPT',
     'PROVIDER_HELD'].includes(e.type),'unknown_terminal_event');
  const efields=e.type==='READ'?"type,attempt,task,evidence":
    e.type==='PROVIDER_HELD'?"type,attempt,task,reason":"type,attempt,task";
  need(keys(e,efields),"history_event_fields");
  need(open?.attempt===e.attempt&&open.task===e.task,"terminal_without_reservation");
  open=null;
  if(e.type==='READ'){
   const matches=task.source.routes.filter(r=>r.record.id===e.evidence);
   need(matches.length===1&&!task.observations.some(o=>o.route===matches[0].id),
     "history_read_evidence");
   const [route]=matches;
   task.observations.push({route:route.id,record:route.record});
  }
  if(e.type==='ACCEPTED'){
   need(task.accepted===null,"duplicate_accept");
   const evidence=[...task.source.gold.evidence].sort();
   need(evidence.every(id=>task.observations.some(o=>o.record.id===id)),
     "history_accept_before_read");
   task.accepted={state:task.source.gold.state,evidence,attempt:e.attempt};
  }
  if(e.type==='PROVIDER_HELD')
    need(['rate_limited','provider_unavailable'].includes(e.reason),'provider_hold_invalid');
  if(e.type==='PROVIDER_HELD'||e.type==='BOUNDARY_VIOLATION')stopped=true;
 }
 need(stopped===s.stopped,"history_stop");
 need(serial===s.reserved&&!!open===!!s.pending,"reservation_count");
 if(open)need(keys(s.pending,"id,task,expires")&&open.attempt===s.pending.id&&
   open.task===s.pending.task&&Number.isSafeInteger(s.pending.expires)&&
   s.pending.expires<=s.deadline,"pending_identity");
 else need(s.pending===null,"pending_identity");
 for(const t of s.tasks){
  const expected=journal.get(t.id);
  need(t.visits===expected.visits,"history_task_visits");
  need(eq(t.observations,expected.observations),"history_task_observations");
  if(expected.accepted){
   need(keys(t.accepted,"state,evidence,attempt")&&
     t.accepted.attempt===expected.accepted.attempt&&
     t.accepted.state===expected.accepted.state&&
     eq(t.accepted.evidence,expected.accepted.evidence),"accepted_evidence");
  }else need(t.accepted===null,"missing_accepted_result");
 }
 return d;
}
async function readExact(f,identity,store){
 const raw=await store.read();
 need(raw&&SHA.test(raw.blob_sha),"checkpoint_missing");
 verifyCheckpoint(f,raw.document,identity);
 return raw;
}
async function persist(f,identity,store,before,document,{recoverTerminalAck=false}={}){
 verifyCheckpoint(f,document,identity);
 let result;
 // Keep expected contents detached from transport serialization/mutation.
 try{result=await store.compareAndSet(before.blob_sha,clone(document));}catch{
   // A throw can arrive after the owner stored this exact transition. Only
   // an already-dispatched terminal write may be reconciled, by one read;
   // a lost reservation acknowledgement must never authorize dispatch.
   if(recoverTerminalAck){
     try{
       const read=await readExact(f,identity,store);
       if(read.blob_sha!==before.blob_sha&&SHA.test(read.commit_sha||"")&&
          read.parent_blob_sha===before.blob_sha&&eq(read.document,document))
         return {status:"written",blob_sha:read.blob_sha,commit_sha:read.commit_sha,
           dispatch:false,checkpoint_write_reconciled:true};
     }catch{/* no proof; never repeat the write */}
   }
   return {status:"indeterminate_reconcile",dispatch:false};
 }
 if(result?.status==="conflict")return {status:"revision_conflict",dispatch:false};
 if(result?.status!=="written"||!SHA.test(result.blob_sha)||!SHA.test(result.commit_sha))return {status:"indeterminate_reconcile",dispatch:false};
 let read;
 try{read=await readExact(f,identity,store);}catch{return {status:"indeterminate_reconcile",dispatch:false};}
 if(read.blob_sha!==result.blob_sha||!eq(read.document,document))return {status:"indeterminate_reconcile",dispatch:false};
 return {status:"written",blob_sha:result.blob_sha,commit_sha:result.commit_sha,dispatch:false};
}
// Reserve only after route admission is independently verified by the owning
// control plane. admission is a trusted host interface, never model input.
export async function reserveTurn({f,identity,store,now,leaseSeconds=90,admission}){
 need(typeof admission==="function","trusted_admission_required");
 const grant=await admission(identity,now);
 if(grant!==true)return {status:"route_held",dispatch:false};
 const before=await readExact(f,identity,store);
 let next;
 try{next=nextTurn(f,before.document.state,now,leaseSeconds);}catch(e){if(e.message==="active lease")return {status:"lease_active",dispatch:false};throw e;}
 if(eq(next.state,before.document.state))return {status:report(next.state).complete?"complete":"held_or_exhausted",dispatch:false};
 const saved=await persist(f,identity,store,before,{...before.document,state:next.state});
 if(saved.status!=="written"||!next.request)return saved;
 return {...saved,status:"reserved",dispatch:true,request:next.request};
}
// Reconcile only the still-current expired attempt. Do not reserve another
// turn, refund its budget, apply the late result, or overwrite a race winner.
async function reconcileExpired({f,identity,store,before}){
 const state=clone(before.document.state),pending=state.pending;
 state.pending=null;state.revision++;
 state.events.push({type:'UNCERTAIN_ATTEMPT',attempt:pending.id,task:pending.task});
 const saved=await persist(f,identity,store,before,{...before.document,state});
 return {...saved,status:saved.status==='written'?'expired_attempt_reconciled':saved.status};
}
// This is a last read/clock fence, not a provider-side transaction. Production
// must still enforce its existing same-attempt one-use permit at the binding.
export async function confirmDispatch({f,identity,store,attempt,task,reservationBlob,notBefore,readNow}){
 const fail={status:'pre_dispatch_indeterminate_reconcile',dispatch:false};
 if(typeof attempt!=='string'||typeof task!=='string'||!SHA.test(reservationBlob||'')||
    !Number.isSafeInteger(notBefore)||typeof readNow!=='function')return fail;
 let before,now;
 try{
   before=await readExact(f,identity,store);
   const pending=before.document.state.pending;
   if(before.blob_sha!==reservationBlob||pending?.id!==attempt||pending.task!==task||
      before.document.state.stopped)return {status:'pre_dispatch_reservation_changed',dispatch:false};
   // Independent readback itself can consume the remaining lease. Sample the
   // trusted clock only after it completes. No clock from candidate/response.
   now=await readNow(identity);
   if(!Number.isSafeInteger(now)||now<notBefore)return fail;
   if(now>=pending.expires){
     const saved=await reconcileExpired({f,identity,store,before});
     return saved.status==='expired_attempt_reconciled'?
       {...saved,status:'pre_dispatch_expired_reconciled'}:fail;
   }
 }catch{return fail;}
 return {status:'ready',now,attempt,dispatch:true};
}
export async function commitTurn({f,identity,store,attempt,action,now}){
 const before=await readExact(f,identity,store);
 const prior=before.document.state.events.find(e=>e.attempt===attempt&&e.type!=="RESERVED");
 if(prior)return {status:"already_terminal",dispatch:false,event:clone(prior)};
 const pending=before.document.state.pending;
 if(pending?.id===attempt&&Number.isSafeInteger(now)&&now>=pending.expires)
   return reconcileExpired({f,identity,store,before});
 const state=acceptTurn(f,before.document.state,attempt,action,now);
 const saved=await persist(f,identity,store,before,{...before.document,state},{recoverTerminalAck:true});
 return {...saved,summary:saved.status==="written"?report(state):null};
}
export async function observeSession({f,identity,store,now}){
 const {blob_sha,document}=await readExact(f,identity,store);
 const s=document.state;
 return {...report(s),schema:"agent-fabric.j11.session_observation.v1",mission_id:identity.mission_id,blob_sha,revision:s.revision,deadline:s.deadline,lease_active:!!s.pending&&now<s.pending.expires,expired:now>=s.deadline,remaining_attempts:s.max_attempts-s.reserved,dispatch_authority:false};
}

const PROVIDER_HOLD_REASONS=new Set(['rate_limited','provider_unavailable']);
// A definite HTTP provider hold is terminal for this mission. Commit it
// through the same CAS + independent readback as normal model actions, without
// pretending an inference result was accepted or silently retrying the turn.
export async function holdProviderTurn({f,identity,store,attempt,reason,now}){
 need(PROVIDER_HOLD_REASONS.has(reason)&&typeof attempt==='string'&&
      Number.isSafeInteger(now),'provider_hold_shape');
 const before=await readExact(f,identity,store);
 const s=before.document.state;
 need(s.pending?.id===attempt&&
      s.events.some(e=>e.type==='RESERVED'&&e.attempt===attempt),
      'provider_hold_requires_current_reservation');
 if(now>=s.pending.expires)return {...await reconcileExpired({f,identity,store,before}),expired_result:true};
 const next=clone(s),pending=next.pending;
 next.pending=null;next.stopped=true;next.revision++;
 next.events.push({type:'PROVIDER_HELD',attempt,task:pending.task,reason});
 const saved=await persist(f,identity,store,before,{...before.document,state:next},{recoverTerminalAck:true});
 if(saved.status!=='written')return {...saved,status:'hold_commit_indeterminate',dispatch:false};
 return {...saved,status:'provider_held',reason,dispatch:false,model_work_accepted:false};
}
