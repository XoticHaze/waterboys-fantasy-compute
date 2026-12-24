// Route selection and exact workload admission for the existing monitored host.
// This file is a review-only candidate. A later independently approved CC work
// item must supply the exact admitted commit; a marker cannot approve itself.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {TECHNOLOGY_WATCH_WORKER_SOURCE,TECHNOLOGY_WATCH_RELEASE_MARKER,validateTechnologyWatchRelease} from './technology-watch-release-admission.mjs';
import {TECHNOLOGY_WATCH_BLOB} from './one-turn.mjs';
const REPO='XoticHaze/waterboys-fantasy-compute';
export const R3='ops/nvidia_j11_cc_release_evidence_r3_intent.json';
export const TECH='ops/nvidia_j11_technology_watch_context_20261222_intent.json';
const CHECKPOINT='experiments/agent-fabric-j11/v1/checkpoints/cc-technology-watch-context-20261222.json';
const APPROVED_CC_ASSIGNMENT_COMMIT=null; // intentionally fails closed until independent exact approval
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const need=(x,m)=>{if(!x)throw Error(m);};
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
export function chooseRoute(before,after){
 const routes=[R3,TECH].filter(p=>before[p]===404&&after[p]===200);
 need([R3,TECH].every(p=>[200,404].includes(before[p])&&[200,404].includes(after[p])),'marker read unavailable');
 need(routes.length===1,'no unique fresh assignment marker');
 return routes[0]===TECH?'technology-watch':'r3';
}
export function checkTechIntent(g,approved,now){
 need(sha(approved)&&g?.cc_assignment_commit===approved,'independent exact CC workload admission missing');
 need(Object.keys(g).sort().join(',')==='cc_assignment_commit,controller_blob,deadline,fixture_blob,max_provider_calls,mission_id,schema,source_release_controller_sha,source_release_run,source_worker_sha'&&
  g.schema==='commandcenter.j11.monitored_technology_watch_context.v1'&&g.mission_id==='cc-technology-watch-context-20261222'&&
  g.fixture_blob===TECHNOLOGY_WATCH_BLOB&&g.controller_blob==='93029ee7adb2b205b6d73e9f2402cf9ce0351d5d'&&
  g.source_worker_sha===TECHNOLOGY_WATCH_WORKER_SOURCE&&sha(g.source_release_controller_sha)&&Number.isSafeInteger(g.source_release_run)&&g.source_release_run>0&&
  g.max_provider_calls===2&&Number.isSafeInteger(g.deadline)&&g.deadline>now&&g.deadline-now<=1800,'exact workload intent mismatch');
}
async function main(){
 const env=process.env, token=env.J11_CHECKPOINT_TOKEN;
 need(env.GITHUB_REPOSITORY===REPO&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_RUN_ATTEMPT==='1'&&env.GITHUB_EVENT_NAME==='push'&&sha(env.GITHUB_SHA)&&typeof token==='string'&&token.length>=20,'wrong host event');
 const e=JSON.parse(await readFile(env.GITHUB_EVENT_PATH));
 need(e.ref==='refs/heads/main'&&e.after===env.GITHUB_SHA&&e.forced===false&&sha(e.before)&&intNonzero(e.before),'unverified predecessor');
 async function get(path){
  const r=await fetch('https://api.github.com/repos/'+REPO+'/'+path,{headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','user-agent':'commandcenter-j11-monitor'},redirect:'error',signal:AbortSignal.timeout(12000)});
  return {status:r.status,v:await r.json()};
 }
 const at=(p,ref)=>get('contents/'+p+'?ref='+ref);
 const before={},after={},current={};
 for(const p of [R3,TECH]){const a=await at(p,e.before),b=await at(p,e.after);before[p]=a.status;after[p]=b.status;current[p]=b.v;}
 const route=chooseRoute(before,after);
 if(route==='r3'){console.log('J11_SELECTED_ROUTE=r3');return;}
 // No checkpoint, deployment, binding or provider access before this exact gate.
 const raw=await readFile(TECH);need(current[TECH].sha===blob(raw)&&raw.length<=4096,'intent content mismatch');
 const grant=JSON.parse(raw);checkTechIntent(grant,APPROVED_CC_ASSIGNMENT_COMMIT,Math.floor(Date.now()/1000));
 const cp=await at(CHECKPOINT,'main');need(cp.status===404,'mission checkpoint already exists or unavailable');
 const run=await get('actions/runs/'+grant.source_release_run);
 const marker=await at(TECHNOLOGY_WATCH_RELEASE_MARKER,grant.source_release_controller_sha);
 const jobs=await get('actions/runs/'+grant.source_release_run+'/jobs?per_page=100');
 need(run.status===200&&marker.status===200&&jobs.status===200,'exact source evidence unavailable');
 validateTechnologyWatchRelease({grant,run:run.v,marker:marker.v,jobs:jobs.v});
 const safe={J11_SELECTED_ROUTE:route,J11_MONITORED_INTENT:e.after,J11_CC_ASSIGNMENT_COMMIT:grant.cc_assignment_commit,
  J11_ADMITTED_WORKER_SOURCE:grant.source_worker_sha,J11_SOURCE_RELEASE_RUN:String(grant.source_release_run),
  J11_SOURCE_RELEASE_CONTROLLER_SHA:grant.source_release_controller_sha,J11_RELEASE_BEGIN:run.v.run_started_at,J11_RELEASE_END:run.v.updated_at};
 for(const [k,v] of Object.entries(safe)){need(typeof v==='string'&&!/[\r\n]/.test(v),'invalid host output');console.log(k+'='+v);}
}
function intNonzero(x){return !/^0+$/.test(x);}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1])await main();
