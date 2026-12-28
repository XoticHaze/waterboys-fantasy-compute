import {MODEL,TECHNOLOGY_WATCH_BLOB} from '../../src/j11_fixed_turn.js';
// Loopback-only, single J11 Service Binding call; never deploy this caller.
// The only configurable payload is a fixed typed task selector; the
// private Worker owns all model prompts, credentials and provider I/O.
const PATH='/j11-once';
const READY='/j11-binding-ready';
const TARGET='https://cc-shared-nvidia-inference.invalid/internal/diagnostics/nvidia-j11';
const HEADERS={'Content-Type':'application/json','Cache-Control':'no-store'};
function reply(status,body){return new Response(JSON.stringify(body),{status,headers:HEADERS});}
const UPSTREAM_ERRORS=new Map([
  [400,new Map([['j11_selector_rejected','j11_upstream_selector_rejected']])],
  [404,new Map([['route_unavailable','j11_upstream_route_unavailable']])],
  [502,new Map([['j11_untrusted_result','j11_upstream_result_rejected']])],
  [503,new Map([['diagnostic_not_admitted','j11_upstream_diagnostic_not_admitted'],
   ['binding_unavailable','j11_upstream_binding_unavailable'],['secret_unavailable','j11_upstream_secret_unavailable'],
   ['j11_adapter_unavailable','j11_upstream_adapter_unavailable']])],
]);
function upstreamClass(status,d){
  return d&&typeof d==='object'&&!Array.isArray(d)&&Object.keys(d).length===1
    ? UPSTREAM_ERRORS.get(status)?.get(d.error) : undefined;
}
async function readPrivate(upstream){
  if(upstream.headers.get('content-type')!=='application/json'||!upstream.body)throw Error('private reply type');
  const reader=upstream.body.getReader(),chunks=[];let count=0;
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      count+=value.length;
      if(count>=4096){await reader.cancel();throw Error('private reply bound');}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(count);let off=0;
  for(const chunk of chunks){bytes.set(chunk,off);off+=chunk.length;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}

async function readBoundedSelector(request) {
  if (request.headers.get('content-type')!=='application/json') return null;
  // Service Bindings need not synthesize Content-Length. Bound the actual
  // stream, and verify the declared length when a caller supplies one.
  const declared=request.headers.get('content-length');
  if (declared!==null && (!/^[1-9][0-9]*$/.test(declared) || Number(declared)>192)) return null;
  if (!request.body) return null;
  const reader=request.body.getReader(), chunks=[]; let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>192) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    if(!size || (declared!==null && Number(declared)!==size)) return null;
    const bytes=new Uint8Array(size); let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  } catch { return null; }
  finally { reader.releaseLock(); }
}

const exactKeys=(x,s)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===s.split(',').sort().join(',');
export function createJ11Caller(){
  let used=false;
  return {async fetch(request,env){
    const u=new URL(request.url);
    if(u.search||!['localhost','127.0.0.1','[::1]'].includes(u.hostname))
      return reply(404,{classification:'local_route_unavailable'});
    if(request.method==='GET'&&u.pathname===READY){
      if(typeof env?.NVIDIA_SERVICE?.fetch!=='function')return reply(503,{classification:'private_binding_unavailable'});
      try{
        // The exact deployed route must reject this literal before key access,
        // pacing, or inference. Detect flag propagation, not provider health.
        const probe=await env.NVIDIA_SERVICE.fetch(new Request(TARGET,{
          method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}));
        const d=await readPrivate(probe), tag=upstreamClass(probe.status,d);
        if(tag==='j11_upstream_selector_rejected')return reply(200,{classification:'private_binding_ready_no_inference'});
        return reply(503,{classification:tag??'j11_service_result_untrusted'});
      }catch{return reply(503,{classification:'j11_service_transport_unknown'});}
    }
    if(request.method!=='POST'||u.pathname!==PATH)return reply(404,{classification:'local_route_unavailable'});
    if(used) return reply(409,{classification:'j11_replay_denied'});
    const selector=await readBoundedSelector(request);
    if(!selector) return reply(400,{classification:'j11_selector_rejected'});
    if(!exactKeys(selector,'fixture_blob,task_id,observed_routes')||!Array.isArray(selector.observed_routes)||
       selector.fixture_blob!==TECHNOLOGY_WATCH_BLOB||selector.task_id!=='I'||
       !((env?.CC_NVIDIA_TECHNOLOGY_WATCH_PHASE==='turn-1'&&selector.observed_routes.join(',')==='latest')||
         (env?.CC_NVIDIA_TECHNOLOGY_WATCH_PHASE==='turn-2'&&selector.observed_routes.join(',')==='latest,prior'))||
       selector.observed_routes.some(x=>typeof x!=='string'))
      return reply(400,{classification:'j11_selector_rejected'});
    if(typeof env?.NVIDIA_SERVICE?.fetch!=='function')return reply(503,{classification:'private_binding_unavailable'});
    // Selector parsing yields. Recheck immediately before the synchronous claim.
    // This is per caller instance, not a replacement for the controller's durable reservation.
    if(used) return reply(409,{classification:'j11_replay_denied'});
    used=true; // One attempt even for indeterminate transport; no blind replay.
    let upstream;
    try{upstream=await env.NVIDIA_SERVICE.fetch(new Request(TARGET,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(selector)}));}
    catch{return reply(503,{classification:'j11_service_transport_unknown'});}
    let d;
    try{d=await readPrivate(upstream);}catch{return reply(502,{classification:'j11_service_result_invalid'});}
    const failure=upstreamClass(upstream.status,d);
    if(failure)return reply(upstream.status,{classification:failure});
    if(!d||d.schema!=='commandcenter.nvidia.j11_candidate_turn.v1'||d.fixture_blob!==selector.fixture_blob||
       d.task_id!==selector.task_id||JSON.stringify(d.observed_routes)!==JSON.stringify(selector.observed_routes)||
       d.private_input_used!==false||d.model_action_executed!==false||d.production_admitted!==false||
       d.provider_attempt_upper_bound!==1||!['candidate_unexecuted','format_or_boundary_rejected',
         'rate_limited','provider_unavailable','transport_or_decode_failure'].includes(d.status))
      return reply(502,{classification:'j11_service_result_untrusted'});
    // Reproduce only the narrow candidate envelope and independent receipt data.
    const safe={schema:d.schema,fixture_blob:d.fixture_blob,task_id:d.task_id,
      observed_routes:d.observed_routes,model:d.model,status:d.status,http_status:d.http_status,
      provider_attempt_upper_bound:1,prompt_tokens:d.prompt_tokens,completion_tokens:d.completion_tokens,
      elapsed_ms:d.elapsed_ms,action:d.action,private_input_used:false,
      model_action_executed:false,production_admitted:false};
    if(safe.model!==MODEL||
       !Number.isInteger(safe.elapsed_ms)||safe.elapsed_ms<0||safe.elapsed_ms>120000||
       (safe.prompt_tokens!==null&&(!Number.isInteger(safe.prompt_tokens)||safe.prompt_tokens<0||safe.prompt_tokens>1000000))||
       (safe.completion_tokens!==null&&(!Number.isInteger(safe.completion_tokens)||safe.completion_tokens<0||safe.completion_tokens>1000000)))
      return reply(502,{classification:'j11_service_result_untrusted'});
    return reply(d.status==='candidate_unexecuted'?200:d.status==='rate_limited'?429:503,safe);
  }};
}
export default createJ11Caller();

