// Opt-in continuation for one actual public technology-watch evidence assignment.
// No transport, queue, credential, deployment, or budget issuance is created here.
// Caller must supply the existing owner authorization and CAS/store + private Service Binding.
import {createHash} from 'node:crypto';
import {makeCheckpoint,verifyCheckpoint,reserveTurn,confirmDispatch,commitTurn,holdProviderTurn,observeSession} from './durable-session.mjs';
import {nextTurn,acceptTurn} from './session.mjs';
import {runOneTurn,TECHNOLOGY_WATCH_BLOB} from './one-turn.mjs';
const mission='cc-technology-watch-context-20261222';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const need=(x,m)=>{if(!x)throw Error(m);};
const schema='agent-fabric.j11.public-technology-watch.v1';
const isSHA=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
export async function advanceTechnologyWatch({phase,fixtureBytes,identity,store,clock,authorize,budgetAdmitted,serviceTurn}){
 need(['intake','turn-1','turn-2','observe'].includes(phase),'invalid phase');
 need(Buffer.isBuffer(fixtureBytes)&&fixtureBytes.length<=16384&&createHash('sha1').update('blob '+fixtureBytes.length+'\0').update(fixtureBytes).digest('hex')===TECHNOLOGY_WATCH_BLOB,'fixture source bytes mismatch');
 const f=JSON.parse(fixtureBytes.toString('utf8'));
 need(f?.schema===schema&&identity?.mission_id===mission&&identity.fixture_blob===TECHNOLOGY_WATCH_BLOB&&identity.max_attempts===3&&identity.controller_blob==='93029ee7adb2b205b6d73e9f2402cf9ce0351d5d','wrong assignment');
 need(typeof clock==='function'&&typeof authorize==='function'&&await authorize(identity,phase)===true,'assignment not admitted');
 const now=await clock(); need(Number.isSafeInteger(now),'invalid trusted clock');
 const existing=await store.read();
 if(phase==='intake'){
  if(existing){verifyCheckpoint(f,existing.document,identity);return {status:'existing',revision:existing.document.state.revision};}
  const d=makeCheckpoint(f,identity,now);
  const seeded=nextTurn(f,d.state,now,30);
  d.state=acceptTurn(f,seeded.state,seeded.request.attempt,{kind:'read',route:'latest'},now);
  const saved=await store.compareAndSet(null,d), read=await store.read();
  need(saved?.status==='written'&&isSHA(saved.commit_sha)&&read?.blob_sha===saved.blob_sha&&eq(read.document,d),'intake CAS not verified');
  return {status:'intake_saved',revision:d.state.revision,blob_sha:read.blob_sha,provider_calls:0};
 }
 need(isSHA(existing?.blob_sha),'missing admitted checkpoint');
 const d=verifyCheckpoint(f,existing.document,identity),s=d.state;
 if(phase==='observe')return observeSession({f,identity,store,now});
 if(s.pending)return {status:'pending_or_uncertain_no_replay',revision:s.revision,dispatch:false};
 if(s.stopped||s.tasks[0].accepted)return {status:'terminal',revision:s.revision,dispatch:false,result:s.tasks[0].accepted};
 const idx=phase==='turn-1'?2:4, routes=s.tasks[0].observations.map(x=>x.route);
 if(s.revision!==idx||!eq(routes,phase==='turn-1'?['latest']:['latest','prior'])||
   (phase==='turn-2'&&s.events.at(-1)?.type!=='READ'))
   return {status:'context_not_eligible_no_replay',revision:s.revision,dispatch:false};
 need(typeof budgetAdmitted==='function'&&typeof serviceTurn==='function','trusted budget/transport required');
 // Bind reservation to this exact authenticated snapshot. If another caller
 // changed the checkpoint, including a now-expired reservation, fail closed.
 const scopedReserve=async args=>{
  let wrote=false;
  const fenced={...store,read:async()=>{const v=await store.read();
    if(!wrote)need(v?.blob_sha===existing.blob_sha,'context changed before reservation');
    return v;},compareAndSet:async(before,value)=>{
    if(before!==existing.blob_sha)return {status:'conflict'};
    const w=await store.compareAndSet(before,value);
    wrote=w?.status==='written';return w;
  }};
  return reserveTurn({...args,store:fenced});
 };
 return runOneTurn({f,identity,store,now,leaseSeconds:90,
  routeAdmitted:()=>authorize(identity,phase),
  budgetAdmitted:grant=>budgetAdmitted({...grant,phase,source_checkpoint_blob:existing.blob_sha}),
  serviceTurn, reserveTurn:scopedReserve,commitTurn,holdProviderTurn,confirmDispatch,
  preDispatchNow:clock,postTurnNow:clock});
}
