"""Existing monitored J11 host: two separate one-use local caller processes.
No provider retry, no new deployment, no direct key exposure to child node.
Runs only after the exact existing workflow admitted the fresh CC work item.
"""
import json, os, re, subprocess, time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import urlopen
import nvidia_role_full_catalog_campaign as incumbent
from technology_watch_live_parity import verify as verify_parity

PHASES=("turn-1","turn-2")
SHA=re.compile(r"[a-f0-9]{40}\Z")
MARK="J11_TECHNOLOGY_WATCH_CONTEXT="
def need(ok,msg):
    if not ok: raise RuntimeError(msg)
def result(stdout):
    rows=[line[len(MARK):] for line in stdout.splitlines() if line.startswith(MARK)]
    need(len(rows)==1 and len(rows[0])<=8192,"exact phase receipt missing")
    value=json.loads(rows[0])
    need(isinstance(value,dict),"invalid phase receipt")
    return value
def prove_ready():
    for attempt in range(3):
        try:
            with urlopen("http://127.0.0.1:8787/j11-binding-ready",timeout=5) as r:
                need(r.status==200 and json.loads(r.read(512))=={"classification":"private_binding_ready_no_inference"},"binding readiness rejected")
                return
        except HTTPError as e:
            tag=json.loads(e.read(512)).get("classification")
            need(tag in {"j11_upstream_diagnostic_not_admitted","j11_service_transport_unknown"},"binding preflight rejected")
        except (URLError,TimeoutError):
            pass
        if attempt!=2: time.sleep(3)
    raise RuntimeError("binding preflight did not converge")
def main():
    base=Path.cwd()
    need(os.environ.get("J11_SELECTED_ROUTE")=="technology-watch" and os.environ.get("J11_DIAGNOSTIC_RESTORE")=="1","host gate missing")
    token=os.environ.pop("J11_CHECKPOINT_TOKEN")
    need(len(token)>=20,"checkpoint token missing")
    checkpoint=os.environ["J11_EXPECTED_CHECKPOINT_BLOB"]
    need(SHA.fullmatch(checkpoint),"exact intake checkpoint missing")
    runner=base/"experiments/agent-fabric-j11/v1/run-technology-watch-assignment.mjs"
    cwd=base/"deployed-source/cloudflare/shared-nvidia-inference"
    receipts=[]
    attempted=0
    out=Path(os.environ["RUNNER_TEMP"])/"j11-technology-watch-result.json"
    def persist(status):
        tmp=out.with_suffix(".tmp")
        tmp.write_text(json.dumps({"schema":"commandcenter.j11.technology_watch_monitored_result.v1",
            "status":status,"phases":receipts,"provider_attempt_upper_bound":attempted,
            "production_admitted":False},separators=(",",":"))+"\n")
        tmp.replace(out)
    persist("INTAKE_VERIFIED_NO_PROVIDER")
    for phase in PHASES:
        need(verify_parity('1'),'exact live parity before phase required')
        # New local caller, no reused one-call closure; require clean port.
        incumbent.CALLER_CMD=("npx","--offline","--yes","wrangler@4.151.3","dev","--config","local-probe/wrangler.j11.jsonc",
                             "--ip","127.0.0.1","--port","8787","--var","CC_NVIDIA_TECHNOLOGY_WATCH_PHASE:"+phase)
        os.chdir(cwd)
        try:
            p=incumbent.open_caller(Path(os.environ["RUNNER_TEMP"])/("j11-technology-"+phase+".log"))
            try:
                prove_ready()
                env={k:v for k,v in os.environ.items() if k not in ("CLOUDFLARE_API_TOKEN","CLOUDFLARE_ACCOUNT_ID")}
                env.update(J11_CHECKPOINT_TOKEN=token,J11_TECHNOLOGY_WATCH_PHASE=phase,
                    J11_PHASE_PRIVATE_BINDING_ADMITTED="1",J11_EXPECTED_CHECKPOINT_BLOB=checkpoint)
                attempted+=1
                persist("PHASE_DISPATCH_ENTERED_TERMINAL_UNVERIFIED")
                child=subprocess.run(["node",str(runner),phase],cwd=base,env=env,check=False,
                                     capture_output=True,text=True,timeout=150)
                # Even a failed or indeterminate process is not retried.
                need(child.returncode==0,"phase did not finish exact readback; inspect durable checkpoint")
                rc=result(child.stdout)
                need(rc.get("status")=="checkpoint_committed" and rc.get("accepted_tasks")==int(phase=="turn-2") and
                    isinstance(rc.get("checkpoint_blob_sha"),str) and SHA.fullmatch(rc["checkpoint_blob_sha"]),"unverified phase checkpoint")
                checkpoint=rc["checkpoint_blob_sha"]
                receipts.append({"phase":phase,"checkpoint_blob_sha":checkpoint,"accepted_tasks":rc["accepted_tasks"]})
                persist("PHASE_CHECKPOINT_VERIFIED")
            finally:
                incumbent.close_caller(p)
        finally:
            os.chdir(base)
    persist("TWO_PHASES_VERIFIED")
    print("J11_TECHNOLOGY_WATCH_TWO_PHASES_VERIFIED")
if __name__=="__main__":
    try: main()
    except Exception:
        print("J11_TECHNOLOGY_WATCH_HELD_CHECK_DURABLE_RECEIPT_NO_REPLAY")
        raise SystemExit(1) from None
