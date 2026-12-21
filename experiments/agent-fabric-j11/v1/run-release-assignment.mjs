// Host for the existing protected WaterBoys J11 workflow. No key access here.
// The workflow must independently admit this exact one-use CC assignment,
// deployed Worker source and private binding before setting its pinned intent ID.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {advanceReleaseAssignment} from './release-resume.mjs';
import {RELEASE_EVIDENCE_BLOB} from './one-turn.mjs';
const need=(x,m)=>{if(!x)throw new Error(m);};
const repo='XoticHaze/waterboys-fantasy-compute';
const mission='cc-release-evidence-20261221-r3';
const intentPath='ops/nvidia_j11_cc_release_evidence_r3_intent.json';
const checkpoint='experiments/agent-fabric-j11/v1/checkpoints/'+mission+'.json';
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const token=process.env.J11_CHECKPOINT_TOKEN;
const commit=process.env.J11_MONITORED_INTENT;
const phase=process.argv[2];
need(['intake','provider','finish'].includes(phase)&&process.env.GITHUB_REPOSITORY===repo&&
 process.env.GITHUB_REF==='refs/heads/main'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&
 sha(commit)&&commit===process.env.GITHUB_SHA&&typeof token==='string'&&token.length>=20,'unadmitted host');
const bytes=await readFile(intentPath);
const grant=JSON.parse(bytes);
const now=()=>Math.floor(Date.now()/1000);
need(Object.keys(grant).sort().join(',')==='cc_assignment_commit,deadline,fixture_blob,mission_id,schema,source_release_controller_sha,source_release_run'&&
 grant.schema==='commandcenter.j11.monitored_release_assignment.v1'&&grant.mission_id===mission&&
 sha(grant.cc_assignment_commit)&&grant.cc_assignment_commit===process.env.J11_CC_ASSIGNMENT_COMMIT&&
 grant.fixture_blob===RELEASE_EVIDENCE_BLOB&&
 Number.isSafeInteger(grant.deadline)&&grant.deadline>now()&&grant.deadline-now()<=1800,'wrong or expired protected intent');
const fixtureBytes=await readFile(new URL('./release-assignment.json',import.meta.url));
need(blob(fixtureBytes)===RELEASE_EVIDENCE_BLOB,'unexpected workload bytes');
const fixture=JSON.parse(fixtureBytes);
const identity={mission_id:mission,fixture_blob:RELEASE_EVIDENCE_BLOB,controller_blob:blob(await readFile(new URL('./durable-session.mjs',import.meta.url))),deadline:grant.deadline,max_attempts:3};
async function api(path,opts={}){
 const r=await fetch('https://api.github.com/repos/'+repo+'/contents/'+path,{...opts,redirect:'error',
  headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json','user-agent':'commandcenter-j11-fixed-workload-v1'},signal:AbortSignal.timeout(12000)});
 return {status:r.status,v:await r.json()};
}
const exact=await api(intentPath+'?ref='+commit);
need(exact.status===200&&exact.v.sha===blob(bytes),'intent mismatch');
const store={
 async read(){
  const {status,v}=await api(checkpoint+'?ref=main');
  if(status===404)return null;
  need(status===200&&v.encoding==='base64'&&v.size>0&&v.size<=65536,'checkpoint unavailable');
  const data=Buffer.from(v.content,'base64');
  need(v.sha===blob(data),'checkpoint bytes mismatch');
  return {blob_sha:v.sha,document:JSON.parse(data)};
 },
 async compareAndSet(expected,d){
  const b=Buffer.from(JSON.stringify(d,null,2)+'\n');
  const {status,v}=await api(checkpoint,{method:'PUT',body:JSON.stringify({branch:'main',
   message:'[skip ci] Persist J11 release-evidence checkpoint revision '+d.state.revision,
   content:b.toString('base64'),...(expected?{sha:expected}:{})})});
  if(status===409||status===422)return {status:'conflict'};
  need((status===200||status===201)&&v.content?.sha===blob(b)&&sha(v.commit?.sha),'checkpoint write not verified');
  return {status:'written',blob_sha:v.content.sha,commit_sha:v.commit.sha};
 }
};
const result=await advanceReleaseAssignment({phase,fixture,identity,store,clock:now,
 authorize:i=>i.mission_id===mission&&i.fixture_blob===grant.fixture_blob,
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
console.log('J11_RELEASE_ASSIGNMENT='+JSON.stringify(result));
if(phase==='intake')need(['assignment_saved','existing'].includes(result.state),'intake incomplete');
if(phase==='provider'){
 need(['candidate_saved','candidate_already_durable'].includes(result.state),'candidate not persisted; do not replay');
 if(process.argv[3]==='--interrupt-after-save'){
  need(result.state==='candidate_saved','newly persisted candidate required for interruption proof');
  process.kill(process.pid,'SIGKILL');
 }
}
if(phase==='finish')need(result.terminal==='ACCEPTED','assignment not accepted; inspect terminal');
