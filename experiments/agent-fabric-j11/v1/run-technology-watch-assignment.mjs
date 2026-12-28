// Host candidate for the same existing protected WaterBoys J11 route.
// No workflow/intent is issued here. The admitted release/phase must supply
// the exact existing private binding, GitHub CAS identity and one-use grant.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {advanceTechnologyWatch} from './technology-watch-context.mjs';
import {TECHNOLOGY_WATCH_BLOB} from './one-turn.mjs';
import {TECHNOLOGY_WATCH_WORKER_SOURCE,TECHNOLOGY_WATCH_RELEASE_MARKER,validateTechnologyWatchRelease} from './technology-watch-release-admission.mjs';
const need=(x,m)=>{if(!x)throw new Error(m);};
const repo='XoticHaze/waterboys-fantasy-compute';
const mission='cc-technology-watch-context-20261222';
const intentPath='ops/nvidia_j11_technology_watch_context_20261222_intent.json';
const checkpoint='experiments/agent-fabric-j11/v1/checkpoints/'+mission+'.json';
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const token=process.env.J11_CHECKPOINT_TOKEN, commit=process.env.J11_MONITORED_INTENT, phase=process.argv[2];
need(['intake','turn-1','turn-2','observe'].includes(phase)&&process.env.GITHUB_REPOSITORY===repo&&
 process.env.GITHUB_REF==='refs/heads/main'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&
 sha(commit)&&commit===process.env.GITHUB_SHA&&typeof token==='string'&&token.length>=20&&
 process.env.J11_TECHNOLOGY_WATCH_PHASE===phase,'unadmitted host');
const bytes=await readFile(intentPath);
const grant=JSON.parse(bytes);
const now=()=>Math.floor(Date.now()/1000);
const workerSource=TECHNOLOGY_WATCH_WORKER_SOURCE;
const ctl='93029ee7adb2b205b6d73e9f2402cf9ce0351d5d';
need(Object.keys(grant).sort().join(',')==='cc_assignment_commit,controller_blob,deadline,fixture_blob,max_provider_calls,mission_id,schema,source_release_controller_sha,source_release_run,source_worker_sha'&&
 grant.schema==='commandcenter.j11.monitored_technology_watch_context.v1'&&grant.mission_id===mission&&
 sha(grant.cc_assignment_commit)&&grant.cc_assignment_commit===process.env.J11_CC_ASSIGNMENT_COMMIT&&
 grant.fixture_blob===TECHNOLOGY_WATCH_BLOB&&grant.controller_blob===ctl&&grant.source_worker_sha===workerSource&&
 process.env.J11_ADMITTED_WORKER_SOURCE===workerSource&&
 sha(grant.source_release_controller_sha)&&grant.source_release_controller_sha===process.env.J11_SOURCE_RELEASE_CONTROLLER_SHA&&
 Number.isSafeInteger(grant.source_release_run)&&grant.source_release_run>0&&String(grant.source_release_run)===process.env.J11_SOURCE_RELEASE_RUN&&
 grant.max_provider_calls===2&&Number.isSafeInteger(grant.deadline)&&grant.deadline>now()&&grant.deadline-now()<=1800,
 'wrong or expired protected intent');
const fixtureBytes=await readFile(new URL('./technology-watch-assignment.json',import.meta.url));
need(blob(fixtureBytes)===TECHNOLOGY_WATCH_BLOB&&blob(await readFile(new URL('./durable-session.mjs',import.meta.url)))===ctl,'unexpected workload/controller bytes');
const identity={mission_id:mission,fixture_blob:TECHNOLOGY_WATCH_BLOB,controller_blob:ctl,deadline:grant.deadline,max_attempts:3};
async function github(path,opts={}){
 const r=await fetch('https://api.github.com/repos/'+repo+'/'+path,{...opts,redirect:'error',
  headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json','user-agent':'commandcenter-j11-fixed-workload-v1'},signal:AbortSignal.timeout(12000)});
 return {status:r.status,v:await r.json()};
}
const api=(path,opts)=>github('contents/'+path,opts);
const exact=await api(intentPath+'?ref='+commit);
need(exact.status===200&&exact.v.sha===blob(bytes),'intent mismatch');
// A caller-supplied run number and source SHA are locators, not admission.
// Re-read the actual completed exact source release and marker before opening
// the checkpoint. The separate live private-binding budget remains required.
const release=await github('actions/runs/'+grant.source_release_run);
const releaseMarker=await api(TECHNOLOGY_WATCH_RELEASE_MARKER+'?ref='+grant.source_release_controller_sha);
const releaseJobs=await github('actions/runs/'+grant.source_release_run+'/jobs?per_page=100');
need(release.status===200&&releaseMarker.status===200&&releaseJobs.status===200,'exact release API read unavailable');
validateTechnologyWatchRelease({grant,run:release.v,marker:releaseMarker.v,jobs:releaseJobs.v});

let reconcileLineage=false;
const store={
 async read(){
  const {status,v}=await api(checkpoint+'?ref=main');
  if(status===404)return null;
  need(status===200&&v.encoding==='base64'&&v.size>0&&v.size<=65536,'checkpoint unavailable');
  const data=Buffer.from(v.content,'base64');
  need(v.sha===blob(data),'checkpoint bytes mismatch');
  const result={blob_sha:v.sha,document:JSON.parse(data)};
  if(!reconcileLineage)return result;
  reconcileLineage=false;
  // The previous CAS may have succeeded despite a lost acknowledgement.
  // Resolve only this exact path's latest commit and its sole parent; an
  // unrelated later commit, ambiguous lineage, or read failure proves nothing.
  try{
   const history=await github('commits?sha=main&per_page=1&path='+encodeURIComponent(checkpoint));
   const tip=history.v?.[0];
   if(history.status!==200||!Array.isArray(history.v)||history.v.length!==1||!sha(tip?.sha)||tip.parents?.length!==1||!sha(tip.parents[0].sha))return result;
   const at=await api(checkpoint+'?ref='+tip.sha), before=await api(checkpoint+'?ref='+tip.parents[0].sha);
   if(at.status===200&&at.v.sha===v.sha&&before.status===200&&sha(before.v.sha))
     return {...result,commit_sha:tip.sha,parent_blob_sha:before.v.sha};
  }catch{/* fail closed, no retry */}
  return result;
 },
 async compareAndSet(expected,d){
  const b=Buffer.from(JSON.stringify(d,null,2)+'\n');
  let result;
  try{result=await api(checkpoint,{method:'PUT',body:JSON.stringify({branch:'main',
   message:'[skip ci] Persist J11 technology-watch context revision '+d.state.revision,
   content:b.toString('base64'),...(expected?{sha:expected}:{})})});}
  catch(error){reconcileLineage=true;throw error;}
  const {status,v}=result;
  if(status===409||status===422)return {status:'conflict'};
  if(!((status===200||status===201)&&v.content?.sha===blob(b)&&sha(v.commit?.sha))){reconcileLineage=true;throw Error('checkpoint write not verified');}
  return {status:'written',blob_sha:v.content.sha,commit_sha:v.commit.sha};
 }
};
const result=await advanceTechnologyWatch({phase,fixtureBytes,identity,store,clock:now,
 authorize:(i,p)=>i.mission_id===mission&&i.fixture_blob===grant.fixture_blob&&p===phase&&now()<grant.deadline,
 budgetAdmitted:g=>g.mission_id===mission&&g.task_fixture_blob===grant.fixture_blob&&
   g.phase===phase&&g.max_calls===1&&g.max_completion_tokens===512&&g.free_only===true&&
   g.source_checkpoint_blob===process.env.J11_EXPECTED_CHECKPOINT_BLOB&&
   process.env.J11_PHASE_PRIVATE_BINDING_ADMITTED==='1'&&now()<grant.deadline,
 serviceTurn:async({selector})=>{
   const fail=code=>{throw Object.assign(new Error('private caller failure'),{code});};
   let reply;
   try{reply=await fetch('http://127.0.0.1:8787/j11-once',{method:'POST',redirect:'error',signal:AbortSignal.timeout(50000),
    headers:{'content-type':'application/json'},body:JSON.stringify(selector)});}
   catch{fail('loopback_unreachable');}
   if(!reply.body||reply.headers.get('content-type')!=='application/json')fail('loopback_invalid_type');
   const reader=reply.body.getReader(), parts=[];
   let total=0,oversized=false;
   try{
    for(;;){
     const {value,done}=await reader.read();
     if(done)break;
     total+=value.length;
     if(total>=4096){oversized=true;await reader.cancel();break;}
     parts.push(value);
    }
   }catch{fail('loopback_body_unreadable');}
   finally{reader.releaseLock();}
   if(oversized||total===0)fail('loopback_invalid_length');
   let d;
   try{d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,total)));}
   catch{fail('loopback_parse_failed');}
   const codes=new Map([[404,['local_route_unavailable','j11_upstream_route_unavailable']],[400,['j11_selector_rejected','j11_upstream_selector_rejected']],
    [409,['j11_replay_denied']],[502,['j11_service_result_invalid','j11_service_result_untrusted','j11_upstream_result_rejected']],
    [503,['private_binding_unavailable','j11_service_transport_unknown','j11_upstream_diagnostic_not_admitted','j11_upstream_binding_unavailable','j11_upstream_secret_unavailable','j11_upstream_adapter_unavailable']]]);
   if(d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).length===1&&Object.hasOwn(d,'classification')){
    fail(codes.get(reply.status)?.includes(d.classification)?d.classification:'loopback_unrecognized_rejection');
   }
   return d;
 }});
console.log('J11_TECHNOLOGY_WATCH_CONTEXT='+JSON.stringify(result));
if(phase==='intake')need(['intake_saved','existing'].includes(result.status),'intake incomplete');
if(phase==='turn-1'||phase==='turn-2')need(result.status==='checkpoint_committed','committed exact context required; do not retry');
if(phase==='turn-1'||phase==='turn-2'){
 const checked=await store.read();
 need(checked?.blob_sha===result.checkpoint_blob_sha&&checked.document.state.pending===null,'terminal checkpoint readback mismatch');
 const state=checked.document.state;
 if(phase==='turn-1')need(result.accepted_tasks===0&&state.events.at(-1)?.type==='READ'&&state.tasks[0].observations.map(v=>v.route).join(',')==='latest,prior','first turn did not acquire missing release context; no replay');
 else need(result.accepted_tasks===1&&state.events.at(-1)?.type==='ACCEPTED','second turn did not accept the evidence-backed disposition');
}
if(phase==='turn-2')need(result.accepted_tasks===1,'distinct task not accepted; inspect saved terminal');
