import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {makeCheckpoint,reserveTurn,commitTurn,holdProviderTurn,confirmDispatch,verifyCheckpoint} from './durable-session.mjs';
import {nextTurn,acceptTurn} from './session.mjs';
import {runOneTurn,FIXTURE_BLOB,FIXED_MODEL} from './one-turn.mjs';
const need=(ok,why)=>{if(!ok)throw Error(why)};
const repo='XoticHaze/waterboys-fantasy-compute';
const folder='experiments/agent-fabric-j11/v1/';
const taskId=process.env.J11_MONITORED_TASK;
need(taskId==='A'||taskId==='B','unregistered_monitored_task');
const mission='j11-monitored-20261221-'+taskId.toLowerCase();
const setupCount=taskId==='A'?14:8;
const rel=folder+'checkpoints/'+mission+'.json';
const api='https://api.github.com/repos/'+repo;
const token=process.env.J11_CHECKPOINT_TOKEN;
const now=()=>Math.floor(Date.now()/1000);
const leaseStamp=process.env.J11_MONITORED_INTENT;
const hash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const sha=s=>/^[a-f0-9]{40}$/.test(s??'');
async function http(path,options={}){
 const response=await fetch(api+path,{...options,redirect:'error',signal:AbortSignal.timeout(12000),
  headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'waterboys-j11-fixed-assignment',...(options.headers??{})}});
 return {status:response.status,value:await response.json()};
}
need(process.env.GITHUB_REPOSITORY===repo&&process.env.GITHUB_REF==='refs/heads/main'&&process.env.GITHUB_RUN_ATTEMPT==='1'&&sha(leaseStamp)&&leaseStamp===process.env.GITHUB_SHA&&token,'unapproved_runner');
const fixture=await readFile(new URL('./fixture.json',import.meta.url));
const controller=await readFile(new URL('./durable-session.mjs',import.meta.url));
need(hash(fixture)===FIXTURE_BLOB&&hash(controller)==='e521c7fc1f4a5203b0011f0b74f09a4c96ac1367','fixture_or_controller_changed');
const f=JSON.parse(fixture);
let identity={mission_id:mission,fixture_blob:FIXTURE_BLOB,controller_blob:hash(controller),deadline:now()+900,max_attempts:setupCount+1};
const precise=async docSha=>{
 const query='?ref='+docSha;
 const r=await http('/contents/'+rel+query);
 if(r.status!==200)return null;
 const b=Buffer.from(r.value.content??'','base64');
 need(r.value.sha===hash(b),'checkpoint_bytes_mismatch');
 return {blob_sha:r.value.sha,document:JSON.parse(b)};
};
async function write(expected,document){
 const content=Buffer.from(JSON.stringify(document,null,2)+'\n');
 const r=await http('/contents/'+rel,{method:'PUT',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({branch:'main',message:'[skip ci] Persist bounded J11 public-fictional checkpoint r'+document.state.revision,
   content:content.toString('base64'),...(expected?{sha:expected}:{})})});
 if(r.status===409||r.status===422)return {status:'conflict'};
 need((r.status===200||r.status===201)&&r.value.content?.sha===hash(content)&&sha(r.value.commit?.sha),'checkpoint_write_unverified');
 return {status:'written',blob_sha:r.value.content.sha,commit_sha:r.value.commit.sha};
}
const store={
 async read(){const current=await precise('main');need(current,'checkpoint_missing');return current;},
 compareAndSet:write,
};
if(process.argv[2]==='prepare'){
 const pre=await http('/contents/'+rel+'?ref=main');
 need(pre.status===404,'mission_already_reserved_or_unreadable');
 let doc=makeCheckpoint(f,identity,now());
 // Deterministic fixture ingestion uses the original controller. None of
 // these public route observations calls a model or a real external service.
 for(let round=0;round<2;round++){
  for(const task of [...f.tasks].sort((a,b)=>a.id.localeCompare(b.id))){
   if(round===1&&taskId==='B'&&task.id!=='A')continue;
   const t=now(), slot=nextTurn(f,doc.state,t,90);
   need(slot.request?.task===task.id,'wrong_setup_rotation');
   const r=task.routes[round];
   doc.state=acceptTurn(f,slot.state,slot.request.attempt,r?{kind:'read',route:r.id}:{kind:'yield'},t);
  }
 }
 const seeded=await write(null,doc);
 need(seeded.status==='written'&&(await precise(seeded.commit_sha))?.blob_sha===seeded.blob_sha,'cannot_seed_or_replay');
 console.log('J11_PUBLIC_EVIDENCE_CHECKPOINT_READY');
 process.exit(0);
}
if(process.argv[2]==='recover'){
 const resume=await store.read();
 need(taskId==='B'&&resume.blob_sha==='5ba25c379927cf14d94e67bf8bc6ca8d5fe5652b','exact_pre_provider_recovery_required');
 const identity=resume.document.identity;
 verifyCheckpoint(f,resume.document,identity);
 need(identity.mission_id===mission&&identity.deadline>now()&&resume.document.state.revision===16&&resume.document.state.reserved===8&&resume.document.state.pending===null,'consumed_or_expired_recovery');
 console.log('J11_EXACT_PRE_PROVIDER_CHECKPOINT_RECOVERED');
 process.exit(0);
}
need(process.argv[2]==='execute','unknown_execution_mode');
const pre=await store.read();
identity=pre.document.identity;
need(identity.mission_id===mission&&identity.fixture_blob===FIXTURE_BLOB&&identity.controller_blob===hash(controller)&&identity.max_attempts===setupCount+1&&pre.document.state.revision===setupCount*2&&pre.document.state.reserved===setupCount&&pre.document.state.pending===null&&identity.deadline>now(),'invalid_prepared_mission_no_replay');
let called=false;
const start=now();
const result=await runOneTurn({f,identity,store,now:start,leaseSeconds:90,
 routeAdmitted:async()=>true,budgetAdmitted:async b=>b.mission_id===mission&&b.model===FIXED_MODEL&&b.max_calls===1&&b.max_completion_tokens===512,
 confirmDispatch,reserveTurn,commitTurn,holdProviderTurn,preDispatchNow:async()=>now(),postTurnNow:async()=>{if(now()<=start)await new Promise(r=>setTimeout(r,1001-Date.now()%1000));return now();},
 serviceTurn:async ({selector})=>{
  need(!called&&selector.task_id===taskId&&selector.observed_routes.join(',')===(taskId==='A'?'registry,mailbox':'direct'),'unexpected_or_replayed_selector');
  called=true;
  const a=await fetch('http://127.0.0.1:8787/j11-once',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(selector),signal:AbortSignal.timeout(50_000)});
  const b=Buffer.from(await a.arrayBuffer());need(b.length>0&&b.length<4096,'bounded_reply_required');return JSON.parse(b);
 }
});
const observed=await store.read();
const terminal=observed.document.state.events.find(e=>e.attempt===result.attempt&&e.type!=='RESERVED');
const proof={schema:'commandcenter.nvidia_j11_monitored_real_assignment.v1',run_id:process.env.GITHUB_RUN_ID,
 source:process.env.GITHUB_SHA,model:FIXED_MODEL,provider_attempted:called,observed_outbound_calls:result.provider_calls,
 status:result.status,provider_classification:result.provider_status??null,http_status:result.receipt?.http_status??null,checkpoint_commit_sha:result.checkpoint_commit_sha??null,checkpoint_blob_sha:observed.blob_sha,
 task_accepted:terminal?.type==='ACCEPTED'&&result.accepted_tasks===1,
 terminal_event:terminal?.type??null,checkpoint_revision:observed.document.state.revision,
 public_input_only:true,prompt_tokens:result.receipt?.prompt_tokens??null,completion_tokens:result.receipt?.completion_tokens??null};
await writeFile(process.env.RUNNER_TEMP+'/j11-monitored-result.json',JSON.stringify(proof,null,2)+'\n',{flag:'wx',mode:0o600});
console.log('J11_MONITORED_RESULT='+JSON.stringify(proof));
need(terminal,'no_durable_terminal_do_not_replay');
