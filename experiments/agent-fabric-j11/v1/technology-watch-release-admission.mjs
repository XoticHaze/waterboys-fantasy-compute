// Read-only exact source-release binding for the existing J11 technology-watch
// assignment. Does not admit provider spend, grant a live binding or write a queue.
import {createHash} from 'node:crypto';
export const TECHNOLOGY_WATCH_WORKER_SOURCE='bad3244a9e0e9b450168345a614e51e63bafae7f';
export const TECHNOLOGY_WATCH_RELEASE_MARKER='ops/nvidia_j11_technology_watch_context_source_trigger.txt';
const REPO='XoticHaze/waterboys-fantasy-compute';
const WORKFLOW='.github/workflows/nvidia-j11-release-evidence-bound-source.yml';
const EXPECTED=Object.freeze({
 reviewed_public_source_sha:TECHNOLOGY_WATCH_WORKER_SOURCE,
 reviewed_public_source_ci_run:'51076632555',
 previous_verified_j11_release_run:'50786819521',
 approval_scope:'existing_private_j11_technology_watch_context_source_only',
 existing_worker:'cc-shared-nvidia-inference',
 preserve_bound_NVIDIA_API_KEY_secrets_store_reference:'true',
 preserve_CC_NVIDIA_DIAGNOSTIC_ENABLED:'0',
 workers_dev:'false',
 preview_urls:'false',
 private_user_data_or_model_response_export:'false',
 no_broker_device_root_customer_actions:'true',
});
const NEED_STEPS=Object.freeze([
 'Require exact separately reviewed technology-watch source release request',
 'Verify exact admitted source commit and parent',
 'Confirm exact binding and disabled diagnostic after deployment',
 'Verify that the exact deployed version inherited original ingress and store',
 'Emit only final redacted source-release status',
 'Publish redacted status only',
]);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const need=(x,m)=>{if(!x)throw Error(m);};
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
export function validateTechnologyWatchRelease({grant,run,marker,jobs}){
 need(grant?.source_worker_sha===TECHNOLOGY_WATCH_WORKER_SOURCE&&
      sha(grant.source_release_controller_sha)&&Number.isSafeInteger(grant.source_release_run)&&
      grant.source_release_run>0,'wrong exact source release intent');
 need(run?.id===grant.source_release_run&&run.head_sha===grant.source_release_controller_sha&&
      run.head_branch==='main'&&run.event==='push'&&run.run_attempt===1&&
      run.status==='completed'&&run.conclusion==='success'&&run.path===WORKFLOW&&
      run.repository?.full_name===REPO,'exact source release run not verified');
 const begin=Date.parse(run.run_started_at),end=Date.parse(run.updated_at);
 need(Number.isFinite(begin)&&Number.isFinite(end)&&end>=begin&&end-begin<=15*60*1000,
      'source release time window unverified');
 need(marker?.encoding==='base64'&&typeof marker.content==='string'&&marker.content.length<=8192&&sha(marker.sha),'source release marker unavailable');
 const raw=Buffer.from(marker.content,'base64');
 need(raw.length>0&&raw.length<=4096&&gitBlob(raw)===marker.sha,'source release marker bytes mismatch');
 const fields={};
 for(const line of raw.toString('utf8').split(/\r?\n/)){
  if(!line.trim())continue;
  const i=line.indexOf('=');
  need(i>0,'non-exact release marker line');
  const key=line.slice(0,i);
  need(Object.hasOwn(EXPECTED,key)&&!Object.hasOwn(fields,key),'unexpected or duplicate source release field');
  fields[key]=line.slice(i+1);
 }
 need(Object.keys(fields).length===Object.keys(EXPECTED).length&&Object.entries(EXPECTED).every(([k,v])=>fields[k]===v),
      'exact source release marker scope mismatch');
 const exact=Array.isArray(jobs?.jobs)?jobs.jobs.filter(j=>j.name==='exact-target-bound-redeploy'):[];
 need(exact.length===1&&exact[0].status==='completed'&&exact[0].conclusion==='success'&&Array.isArray(exact[0].steps),
      'exact source release job unverified');
 for(const name of NEED_STEPS){
  const steps=exact[0].steps.filter(s=>s.name===name);
  need(steps.length===1&&steps[0].conclusion==='success','required source release step unverified');
 }
 return Object.freeze({source_release_run:run.id,source_release_controller_sha:run.head_sha,
  source_worker_sha:TECHNOLOGY_WATCH_WORKER_SOURCE,source_release_job:exact[0].id,
  provider_call_authorized:false,live_binding_verified:false});
}
