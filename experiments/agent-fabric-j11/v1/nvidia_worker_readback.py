#!/usr/bin/env python3
"""Fixed, read-only SlenderIQ NVIDIA Worker readback for the existing release lane."""
import argparse
from datetime import datetime, timezone
import json
from hashlib import sha256
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

ACCOUNT = "ce43cd7b917d98a4bb4866d30eed99c0"
WORKER = "cc-shared-nvidia-inference"
BASE = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/workers/scripts/{WORKER}"
UUID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\Z")
MAX = 128 * 1024


class Held(Exception):
    """Only fixed reason strings may leave the provider client."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def uuid(value):
    return isinstance(value, str) and UUID.fullmatch(value) is not None


def unique_keys(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate JSON field")
        obj[key] = value
    return obj


def fixed_get(secret, opener):
    def get(endpoint):
        if not (endpoint in ("deployments", "subdomain")
                or endpoint.startswith("versions/") and uuid(endpoint[9:])):
            raise Held("UNAPPROVED_ENDPOINT")
        req = Request(
            f"{BASE}/{endpoint}", method="GET",
            headers={"Authorization": f"Bearer {secret}", "Accept": "application/json",
                     "User-Agent": "cc-nvidia-worker-readonly-r1"},
        )
        try:
            with opener.open(req, timeout=12) as response:
                if response.status != 200:
                    raise Held("PROVIDER_READ_UNAVAILABLE")
                raw = response.read(MAX + 1)
            if len(raw) > MAX:
                raise Held("PROVIDER_METADATA_TOO_LARGE")
            payload = json.loads(raw, object_pairs_hook=unique_keys)
        except HTTPError as exc:
            codes = {401, 403, 404, 429}
            raise Held(f"PROVIDER_HTTP_{exc.code}" if exc.code in codes
                       else "PROVIDER_HTTP_OTHER") from None
        except (URLError, OSError, ValueError, RecursionError):
            raise Held("PROVIDER_READ_OR_JSON_ERROR") from None
        if not isinstance(payload, dict) or payload.get("success") is not True:
            raise Held("PROVIDER_RESPONSE_NOT_ATTESTED")
        result = payload.get("result")
        if not isinstance(result, dict):
            raise Held("PROVIDER_RESULT_UNEXPECTED")
        return result
    return get


def active(get):
    rows = get("deployments").get("deployments")
    if not isinstance(rows, list) or not rows or not isinstance(rows[0], dict):
        raise Held("LATEST_DEPLOYMENT_UNAVAILABLE")
    current = rows[0]
    versions = current.get("versions")
    if not isinstance(versions, list) or len(versions) != 1 or not isinstance(versions[0], dict):
        raise Held("NOT_SINGLE_FULL_TRAFFIC_VERSION")
    deployment_id = current.get("id")
    version_id = versions[0].get("version_id")
    percent = versions[0].get("percentage")
    if type(percent) not in (float, int) or percent != 100:
        raise Held("NOT_SINGLE_FULL_TRAFFIC_VERSION")
    if not (uuid(deployment_id) and uuid(version_id)):
        raise Held("DEPLOYMENT_IDENTITY_INVALID")
    return deployment_id, version_id


def inspect(get, expected_version=None, expected_deployment=None, expected_store=None):
    deployment, version = active(get)
    info = get(f"versions/{version}")
    if info.get("id") != version:
        raise Held("VERSION_DETAIL_IDENTITY_MISMATCH")
    resources = info.get("resources")
    bindings = resources.get("bindings") if isinstance(resources, dict) else None
    names = ("NVIDIA_API_KEY", "CC_NVIDIA_DIAGNOSTIC_ENABLED")
    if not isinstance(bindings, list) or len(bindings) != 2 or not all(
        isinstance(row, dict) and row.get("name") in names for row in bindings
    ):
        raise Held("ACTIVE_BINDING_SET_CHANGED")
    by_name = {row["name"]: row for row in bindings}
    if set(by_name) != set(names):
        raise Held("ACTIVE_BINDING_SET_CHANGED")
    secret = by_name[names[0]]
    binding_id = secret.get("store_id")
    if (secret.get("type") != "secrets_store_secret" or secret.get("secret_name") != names[0]
        or not isinstance(binding_id, str) or not re.fullmatch(r"[a-f0-9]{32}", binding_id)):
        raise Held("ACTIVE_SECRET_STORE_REFERENCE_UNVERIFIED")
    if expected_store is not None and binding_id != expected_store:
        raise Held("ACTIVE_SECRET_STORE_DIFFERS_FROM_BOUND_CONFIG")
    flag = by_name[names[1]]
    if flag.get("type") != "plain_text" or flag.get("text") != "0":
        raise Held("ACTIVE_DIAGNOSTIC_NOT_DISABLED")
    ingress = get("subdomain")
    if ingress.get("enabled") is not False or ingress.get("previews_enabled") is not False:
        raise Held("WORKER_SUBDOMAIN_OR_PREVIEW_NOT_DISABLED")
    if active(get) != (deployment, version):
        raise Held("DEPLOYMENT_CHANGED_DURING_READ")
    if expected_version is not None and version != expected_version:
        raise Held("ACTIVE_VERSION_DIFFERS_FROM_REVIEWED_PREDECESSOR")
    if expected_deployment is not None and deployment != expected_deployment:
        raise Held("ACTIVE_DEPLOYMENT_DIFFERS_FROM_REVIEWED_PREDECESSOR")
    return {
        "deployment_id": deployment, "active_version_id": version,
        "single_full_traffic_version": True,
        "binding_name_type": {"NVIDIA_API_KEY": "secrets_store_secret",
                              "CC_NVIDIA_DIAGNOSTIC_ENABLED": "plain_text"},
        "diagnostic_disabled": True, "workers_dev_disabled": True,
        "previews_disabled": True, "source_content_attested": False,
        "custom_ingress_attested": False,
    }


def bound_store(path):
    """Compare the existing ephemeral Wrangler manifest without emitting it."""
    try:
        with Path(path).open("rb") as stream:
            raw = stream.read(MAX + 1)
        if len(raw) > MAX:
            raise ValueError("manifest too large")
        doc = json.loads(raw, object_pairs_hook=unique_keys)
        rows = doc["secrets_store_secrets"]
        ref = rows[0]
        if (doc["name"] != WORKER or doc["workers_dev"] is not False
                or doc["preview_urls"] is not False
                or doc["vars"]["CC_NVIDIA_DIAGNOSTIC_ENABLED"] != "0"
                or len(rows) != 1 or ref["binding"] != "NVIDIA_API_KEY"
                or ref["secret_name"] != "NVIDIA_API_KEY"
                or not re.fullmatch(r"[a-f0-9]{32}", ref["store_id"])):
            raise ValueError("unexpected binding")
        return ref["store_id"]
    except (OSError, ValueError, KeyError, IndexError, TypeError, RecursionError):
        raise Held("EPHEMERAL_BOUND_CONFIG_INVALID") from None


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--expected-version")
    args.add_argument("--expected-deployment")
    args.add_argument("--compare-bound-config")
    args.add_argument("--redact-identities", action="store_true")
    args.add_argument("--publish-baseline-fingerprint", action="store_true")
    args.add_argument("--expected-baseline-fingerprint")
    ns = args.parse_args()
    out = {"schema": "commandcenter.nvidia_worker_readonly.v1",
           "observed_utc": datetime.now(timezone.utc).isoformat(),
           "account_role": "ORIGINAL_SLENDERIQ", "worker": WORKER,
           "provider_writes": 0, "nvidia_calls": 0}
    try:
        if any(c is not None and not uuid(c) for c in
               (ns.expected_version, ns.expected_deployment)):
            raise Held("INVALID_EXPECTED_IDENTITY")
        if ns.publish_baseline_fingerprint and (not ns.redact_identities or ns.expected_version or ns.expected_deployment
                                                or ns.expected_baseline_fingerprint):
            raise Held("BASELINE_AUDIT_MUST_BE_REDACTED_UNCONDITIONED")
        if ns.expected_baseline_fingerprint is not None and not re.fullmatch(r"[a-f0-9]{64}", ns.expected_baseline_fingerprint):
            raise Held("EXPECTED_BASELINE_FINGERPRINT_INVALID")
        if os.environ.get("CLOUDFLARE_ACCOUNT_ID") != ACCOUNT:
            raise Held("EXACT_EXISTING_ACCOUNT_NOT_SELECTED")
        token = os.environ.get("CLOUDFLARE_API_TOKEN", "")
        if not token or len(token) > 2048 or not token.isascii() or any(
             not 33 <= ord(ch) <= 126 for ch in token):
            raise Held("EXISTING_EXECUTOR_IDENTITY_NOT_AVAILABLE")
        seen = inspect(fixed_get(token, build_opener(NoRedirect())),
                       ns.expected_version, ns.expected_deployment,
                       bound_store(ns.compare_bound_config) if ns.compare_bound_config else None)
        fingerprint = sha256("|".join(("CC_NVIDIA_J11_BASELINE_V1", ACCOUNT, WORKER,
                            seen["deployment_id"], seen["active_version_id"])).encode("ascii")).hexdigest()
        if ns.expected_baseline_fingerprint is not None and fingerprint != ns.expected_baseline_fingerprint:
            raise Held("LIVE_BASELINE_DIFFERS_FROM_EXACT_RELEASE_REQUEST")
        out.update(seen)
        if ns.publish_baseline_fingerprint:
            out["baseline_fingerprint"] = fingerprint
        if ns.redact_identities:
            del out["deployment_id"]
            del out["active_version_id"]
            out["identities_redacted"] = True
            out["expected_active_version_matched"] = ns.expected_version is not None
        out["status"] = "ACTIVE_VERSION_METADATA_VERIFIED"
    except Held as exc:
        out.update(status="HELD", reason=str(exc))
    print(json.dumps(out, sort_keys=True))
    return int(out["status"] == "HELD")


if __name__ == "__main__":
    sys.exit(main())
