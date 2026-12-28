import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {TECHNOLOGY_WATCH_WORKER_SOURCE as SOURCE,validateTechnologyWatchRelease as validate} from './technology-watch-release-admission.mjs';
const workerSource=SOURCE, head='f'.repeat(40), runId=123456789;
const names=[
 'Require exact separately reviewed technology-watch source release request',
 'Verify exact admitted source commit and parent',
 'Confirm exact binding and disabled diagnostic after deployment',
 'Verify that the exact deployed version inherited original ingress and store',
 'Emit only final redacted source-release status',
 'Publish redacted status only',
];
function marker(source=SOURCE,extra=''){
 const raw=Buffer.from([
  'reviewed_public_source_sha='+source,'reviewed_public_source_ci_run=51076632555',
  'previous_verified_j11_release_run=50786819521','approval_scope=existing_private_j11_technology_watch_context_source_only',
  'existing_worker=cc-shared-nvidia-inference','preserve_bound_NVIDIA_API_KEY_secrets_store_reference=true',
  'preserve_CC_NVIDIA_DIAGNOSTIC_ENABLED=0','workers_dev=false','preview_urls=false',
  'private_user_data_or_model_response_export=false','no_broker_device_root_customer_actions=true',extra,
 ].join('\n'));
 return {encoding:'base64',content:raw.toString('base64'),sha:createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')};
}
function fixture(){
 return {grant:{source_worker_sha:SOURCE,source_release_controller_sha:head,source_release_run:runId},
  run:{id:runId,head_sha:head,head_branch:'main',event:'push',run_attempt:1,status:'completed',conclusion:'success',path:'.github/workflows/nvidia-j11-release-evidence-bound-source.yml',repository:{full_name:'XoticHaze/waterboys-fantasy-compute'},run_started_at:'2026-12-22T14:00:00Z',updated_at:'2026-12-22T14:05:00Z'},
  marker:marker(),jobs:{jobs:[{id:42,name:'exact-target-bound-redeploy',status:'completed',conclusion:'success',steps:names.map(name=>({name,conclusion:'success'}))}]}};
}
test('exact independent release and marker accepted, no provider admission',()=>{
 const d=validate(fixture());
 assert.equal(d.source_worker_sha,SOURCE);
 assert.equal(d.provider_call_authorized,false);
 assert.equal(d.live_binding_verified,false);
});
test('old parent source cannot masquerade as attested release',()=>{
 const f=fixture();f.grant.source_worker_sha='fc47709d1af079ab6c60e08ae1fbaf39880df51b';assert.throws(()=>validate(f),/wrong exact source/);
});
for(const [name,mutate] of [
 ['wrong controller',x=>x.run.head_sha='1'.repeat(40)],
 ['wrong event',x=>x.run.event='pull_request'],
 ['rerun',x=>x.run.run_attempt=2],
 ['source release failed',x=>x.run.conclusion='failure'],
 ['wrong workflow',x=>x.run.path='other.yml'],
 ['wrong repository',x=>x.run.repository.full_name='other/repo'],
 ['invalid time window',x=>x.run.updated_at='2026-12-22T15:00:00Z'],
 ['old source marker',x=>x.marker=marker('fc47709d1af079ab6c60e08ae1fbaf39880df51b')],
 ['marker duplicate scope',x=>x.marker=marker(SOURCE,'workers_dev=true')],
 ['arbitrary marker field',x=>x.marker=marker(SOURCE,'private_provider_identity=fake')],
 ['marker blob mismatch',x=>x.marker.sha='1'.repeat(40)],
 ['missing exact job',x=>x.jobs.jobs=[]],
 ['job step skipped',x=>x.jobs.jobs[0].steps[4].conclusion='skipped'],
 ['duplicate final step',x=>x.jobs.jobs[0].steps.push(x.jobs.jobs[0].steps[4])],
]){
 test(name+' fails closed',()=>{const f=fixture();mutate(f);assert.throws(()=>validate(f));});
}
test('runner matches attested source and verifies before checkpoint reads',()=>{
 const runner=readFileSync(new URL('./run-technology-watch-assignment.mjs',import.meta.url),'utf8');
 assert.ok(runner.includes('const workerSource=TECHNOLOGY_WATCH_WORKER_SOURCE'));
 assert.ok(runner.indexOf('validateTechnologyWatchRelease({grant,run:release.v,marker:releaseMarker.v,jobs:releaseJobs.v})')<runner.indexOf('const store='));
 assert.ok(runner.includes("process.env.J11_PHASE_PRIVATE_BINDING_ADMITTED==='1'"));
});
