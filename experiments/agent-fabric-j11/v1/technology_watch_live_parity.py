"""Read-only parity across the existing isolated diagnostic window.
The reference is generated inside the existing pre-enable exact source probe.
No credentials, raw modules or account/secret identities leave the runner.
"""
from pathlib import Path
import base64, hashlib, json, os, re, sys
from urllib.request import Request,build_opener
from nvidia_worker_readback import ACCOUNT,WORKER,NoRedirect,fixed_get,active
def need(ok):
    if not ok: raise RuntimeError("TECHNOLOGY_WATCH_LIVE_PARITY_UNVERIFIED")
def manifest_digest(manifest):
    return hashlib.sha256(json.dumps(manifest,sort_keys=True,separators=(",",":")).encode()).hexdigest()
def store_digest(value):
    need(isinstance(value,str) and re.fullmatch(r"[a-f0-9]{32}",value))
    return hashlib.sha256(value.encode()).hexdigest()
def bindings(get,version,flag):
    info=get("versions/"+version)
    need(info.get("id")==version)
    rows=info.get("resources",{}).get("bindings")
    need(isinstance(rows,list) and len(rows)==2)
    by={b.get("name"):b for b in rows}
    need(set(by)=={"NVIDIA_API_KEY","CC_NVIDIA_DIAGNOSTIC_ENABLED"})
    key=by["NVIDIA_API_KEY"]; switch=by["CC_NVIDIA_DIAGNOSTIC_ENABLED"]
    need(key.get("type")=="secrets_store_secret" and key.get("secret_name")=="NVIDIA_API_KEY")
    need(switch.get("type")=="plain_text" and switch.get("text")==flag)
    return store_digest(key.get("store_id"))
def modules(version,token):
    need(re.fullmatch(r"[a-f0-9-]{36}",version))
    req=Request(f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/workers/workers/{WORKER}/versions/{version}?include=modules",
        headers={"Authorization":"Bearer "+token,"Accept":"application/json"})
    with build_opener(NoRedirect()).open(req,timeout=15) as response:
        raw=response.read(8*1024*1024+1)
    need(len(raw)<=8*1024*1024)
    row=json.loads(raw); data=row["result"];items=data["modules"]
    need(row.get("success") is True and data["id"]==version and isinstance(items,list) and 1<=len(items)<=64)
    manifest={}
    for item in items:
        name=item["name"]; need(isinstance(name,str) and name not in manifest)
        blob=base64.b64decode(item["content_base64"],validate=True);need(0<len(blob)<=4*1024*1024)
        manifest[name]=(item["content_type"],hashlib.sha256(blob).hexdigest())
    need(data["main_module"] in manifest)
    return data["main_module"],manifest
def verify(flag):
    need(flag in ("0","1") and os.environ.get("CLOUDFLARE_ACCOUNT_ID")==ACCOUNT)
    token=os.environ["CLOUDFLARE_API_TOKEN"]
    get=fixed_get(token,build_opener(NoRedirect()))
    d,v=active(get)
    baseline=json.loads((Path(os.environ["RUNNER_TEMP"])/"j11-technology-parity.json").read_text())
    need(set(baseline)=={"module_digest","store_digest"})
    current={"module_digest":manifest_digest(modules(v,token)),"store_digest":bindings(get,v,flag)}
    ingress=get("subdomain")
    need(ingress.get("enabled") is False and ingress.get("previews_enabled") is False and active(get)==(d,v) and current==baseline)
    return True
if __name__=="__main__":
    try:
        need(len(sys.argv)==2);verify(sys.argv[1]);print("J11_TECHNOLOGY_WATCH_PARITY_VERIFIED")
    except Exception:
        print("J11_TECHNOLOGY_WATCH_PARITY_HELD");raise SystemExit(1) from None
