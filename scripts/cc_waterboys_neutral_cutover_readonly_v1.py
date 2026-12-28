#!/usr/bin/env python3
"""Fixed GET-only deployment credential readiness; no tokens or provider bodies in receipts."""
from __future__ import annotations
import json
import os
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler

API = "https://api.cloudflare.com/client/v4"
ORIGINAL = "ce43cd7b917d98a4bb4866d30eed99c0"
NEUTRAL = "b33595eb85f346b0d1bf201810b4499a"
# Provider token identifier (not a bearer), already present in the historic
# waterboys-cloudflare-scope-audit-r1.json receipt.
HISTORICAL_WATERBOYS_ID = "2d2e801428e35d1dd3b6566918f6bb38"
CHECKS = {
    "original_waterboys_settings": f"/accounts/{ORIGINAL}/workers/scripts/waterboys-fantasy-broker/settings",
    "original_nvidia_settings": f"/accounts/{ORIGINAL}/workers/scripts/cc-shared-nvidia-inference/settings",
    "original_workers_subdomain": f"/accounts/{ORIGINAL}/workers/subdomain",
    "original_access_organizations": f"/accounts/{ORIGINAL}/access/organizations",
    "original_access_apps": f"/accounts/{ORIGINAL}/access/apps?per_page=1",
    "neutral_broker_settings": f"/accounts/{NEUTRAL}/workers/scripts/reference-release-broker-v1/settings",
    "neutral_maintainer_settings": f"/accounts/{NEUTRAL}/workers/scripts/reference-release-maintainer-v1/settings",
    "neutral_maintenance_authority_settings": f"/accounts/{NEUTRAL}/workers/scripts/reference-maintenance-authority-v1/settings",
    "neutral_pi_owner_settings": f"/accounts/{NEUTRAL}/workers/scripts/research-compute-public/settings",
}
VERIFY = {
    "user": "/user/tokens/verify",
    "original_account": f"/accounts/{ORIGINAL}/tokens/verify",
}
ALLOWED = frozenset(CHECKS.values()) | frozenset(VERIFY.values())
HTTP = {200, 400, 401, 403, 404, 429, 500, 502, 503}

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


def urlopen(request, timeout):
    return build_opener(NoRedirect()).open(request, timeout=timeout)


def read(token, path, identity=False):
    if path not in ALLOWED or (identity and path not in VERIFY.values()):
        raise ValueError("FIXED_GET_PATH_REQUIRED")
    if not token:
        return "NOT_CONFIGURED", None
    try:
        req = Request(API + path, headers={"Authorization": "Bearer " + token,
            "Accept": "application/json", "User-Agent": "cc-waterboys-neutral-cutover-readonly-v1"},
            method="GET")
        with urlopen(req, timeout=8) as reply:
            status = reply.status if reply.status in HTTP else "HTTP_OTHER"
            if status != 200:
                return status, None
            try:
                raw = reply.read(32769)
                obj = json.loads(raw) if len(raw) <= 32768 else {}
                if not isinstance(obj, dict) or obj.get("success") is not True:
                    return "HTTP200_UNVERIFIED", None
                if not identity:
                    return status, None
                result = obj.get("result")
                if not isinstance(result, dict) or result.get("status") != "active":
                    return status, "UNVERIFIED"
                token_id = result.get("id")
                if not isinstance(token_id, str) or len(token_id) != 32 or any(c not in "0123456789abcdef" for c in token_id):
                    return status, "UNVERIFIED"
                return status, "HISTORICAL_WATERBOYS_MATCH" if token_id == HISTORICAL_WATERBOYS_ID else "OTHER_VERIFIED_ID"
            except (ValueError, TypeError, OSError):
                return "HTTP200_UNVERIFIED", None
    except HTTPError as exc:
        return exc.code if exc.code in HTTP else "HTTP_OTHER", None
    except (URLError, TimeoutError, OSError, ValueError):
        return "TRANSPORT_UNAVAILABLE", None


def summarize(token):
    if not token:
        return {"configured": False, "identity_class": "NOT_CONFIGURED",
                "identity_verify_http": {}, "read_http": {},
                "waterboys_wrangler_reads_ready": False, "nvidia_wrangler_reads_ready": False,
                "original_access_reads_ready": False, "neutral_get_denial_observed": False}
    verification = {}
    identity_class = "UNVERIFIED"
    for role, path in VERIFY.items():
        status, classified = read(token, path, identity=True)
        verification[role] = status
        if classified in ("HISTORICAL_WATERBOYS_MATCH", "OTHER_VERIFIED_ID"):
            identity_class = "HISTORICAL_WATERBOYS_MATCH" if classified == "HISTORICAL_WATERBOYS_MATCH" else (
                "OTHER_ACTIVE_USER_TOKEN" if role == "user" else "ACTIVE_ORIGINAL_ACCOUNT_TOKEN")
            break
    observed = {name: read(token, path)[0] for name, path in CHECKS.items()}
    return {"configured": True, "identity_class": identity_class,
        "identity_verify_http": verification, "read_http": observed,
        "waterboys_wrangler_reads_ready": all(observed[k] == 200 for k in ("original_waterboys_settings","original_workers_subdomain")),
        "nvidia_wrangler_reads_ready": all(observed[k] == 200 for k in ("original_nvidia_settings","original_workers_subdomain")),
        "original_access_reads_ready": all(observed[k] == 200 for k in ("original_access_organizations","original_access_apps")),
        "neutral_get_denial_observed": all(observed[k] in (401,403,404) for k in CHECKS if k.startswith("neutral_"))}


def main():
    if os.environ.get("CC_CF_ORIGINAL_ACCOUNT", "").strip() != ORIGINAL:
        raise SystemExit("ORIGINAL_ACCOUNT_MISMATCH")
    out = Path(os.environ["CC_WATERBOYS_CUTOVER_RECEIPT"])
    receipt = {
        "schema": "commandcenter.cloudflare.waterboys_neutral_cutover_readiness.v1",
        "github_run_id": os.environ.get("GITHUB_RUN_ID", ""),
        "github_head_sha": os.environ.get("GITHUB_SHA", ""),
        "cloudflare_mutations": 0, "credential_values_exported": False,
        "token_ids_exported": False, "write_denial_proven": False,
        "deployment_proven": False, "release_admitted": False,
        "routes": {
            "waterboys_r2": summarize(os.environ.get("CC_CF_R2_TOKEN", "").strip()),
            "waterboys_legacy": summarize(os.environ.get("CC_CF_LEGACY_TOKEN", "").strip()),
        },
    }
    out.write_text(json.dumps(receipt, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    print("CC_WATERBOYS_CUTOVER_READINESS_RECEIPT_WRITTEN=1")
    for name, route in receipt["routes"].items():
        print(name.upper()+"_IDENTITY="+route["identity_class"])
        for key in ("waterboys_wrangler_reads_ready","nvidia_wrangler_reads_ready","original_access_reads_ready","neutral_get_denial_observed"):
            print(name.upper()+"_"+key.upper()+"="+str(int(route[key])))


if __name__ == "__main__":
    main()
