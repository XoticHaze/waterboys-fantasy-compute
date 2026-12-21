// Owner-side fixed-path Contents CAS. No network credential, workflow, Service
// Binding, store instance or route is added here. The existing owner supplies
// the authenticated Contents adapter and independently verified admission.
import {createHash} from 'node:crypto';
const NAMESPACE='experiments/agent-fabric-j11/v1/checkpoints/';
const REPO='XoticHaze/waterboys-fantasy-compute';
const sha=x=>typeof x==='string'&&/^[0-9a-f]{40}$/.test(x);
const name=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{1,78}$/.test(x);
const max=65536;
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const need=(x,m)=>{if(!x)throw Error(m)};
const contents=(body)=>new TextDecoder('utf-8',{fatal:true}).decode(body);

export function createFixedCheckpointOwner({mission,ref='main',receiptScope,api,authorized}) {
  need(name(mission)&&typeof authorized==='function'&&typeof api==='function','owner adapter invalid');
  const proof=receiptScope==='archive-proof';
  need((proof&&ref==='assistant/j11-context-cas-20261221'&&mission==='offline-quote-context-cas-20261221')||
    (!proof&&receiptScope==='protected-assignment'&&ref==='main'&&!mission.startsWith('offline-')),'checkpoint outside owner scope');
  const target=Object.freeze({repo:REPO,ref,path:NAMESPACE+mission+'.json'});
  async function permit(action) {
    need(await authorized({receiptScope,mission,action})===true,'checkpoint owner not admitted');
  }
  return Object.freeze({
    async read() {
      await permit('read');
      const v=await api('read',target);
      if(v?.status===404)return null;
      need(v?.status===200&&sha(v.content_sha)&&typeof v.content_text==='string','checkpoint unavailable');
      const b=Buffer.from(v.content_text,'utf8');
      need(b.length>0&&b.length<=max&&blob(b)===v.content_sha,'checkpoint bytes mismatch');
      return {blob_sha:v.content_sha,document:JSON.parse(contents(b))};
    },
    async compareAndSet(expected, document) {
      await permit('write');
      need((expected===null||sha(expected))&&document?.identity?.mission_id===mission,'checkpoint identity invalid');
      const raw=JSON.stringify(document,null,2)+'\n', b=Buffer.from(raw,'utf8');
      need(b.length>0&&b.length<=max,'checkpoint too large');
      const v=await api(expected===null?'create':'update',{...target,expected,content_text:raw});
      if(v?.status===409||v?.status===422)return {status:'conflict'};
      need(v?.status===(expected===null?201:200)&&v.content_sha===blob(b)&&sha(v.commit_sha),'checkpoint write not verified');
      return {status:'written',blob_sha:v.content_sha,commit_sha:v.commit_sha};
    },
  });
}

// The workflow's exact binding and signed one-use scope checks are supplied;
// absence of this adapter does not change any default caller or existing job.
export function createOwnerBoundQuote({identity,checkedContextCaller,receiptScope='protected-assignment',ref='main',api,verifyAdmission,now=Date.now}) {
  need(typeof verifyAdmission==='function'&&typeof checkedContextCaller==='function','missing owning admission or pinned caller');
  const authorized=({operation,stage})=>verifyAdmission({identity:{...identity},receiptScope,operation,stage});
  const store=createFixedCheckpointOwner({mission:identity.mission_id,ref,receiptScope,api,
    authorized:({action})=>authorized({operation:action==='read'?'checkpoint_read':'checkpoint_write',stage:null})});
  return checkedContextCaller({identity,store,authorize:authorized,now});
}
