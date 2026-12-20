"""Local-only structural review of the owner-held J11 source release workflow.
Never executes its embedded Cloudflare calls or deploys a Worker.
"""
import ast
import base64
import io
import json
import os
import pathlib
import re
import unittest
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from unittest.mock import patch

ROOT=pathlib.Path(__file__).resolve().parents[3]
WORKFLOW=ROOT/".github/workflows/nvidia-j11-v2-bound-source-release-r1.yml"
SOURCE="e954bf5964a7d7d25888881d4894ce25400bf1ac"
PREDECESSOR="b5ec0a32-9ac1-43d4-a87e-7e52a68d4c35"
BASE="7ff97c4982b32cf08900dea000dd269a1f9d8ff1"
CI="46143876262"

def scripts(text):
    lines=text.splitlines();out=[];i=0
    while i<len(lines):
        line=lines[i];match=re.match(r"^(\s*)python(?:3)? - <<'PY'\s*$",line)
        if not match: i+=1;continue
        prefix=len(match.group(1));block=[];i+=1
        while i<len(lines) and lines[i].strip()!="PY":
            current=lines[i]
            if current.strip() and current[:prefix]!=" "*prefix:
                raise ValueError("heredoc_indentation_invalid")
            block.append(current[prefix:])
            i+=1
        if i>=len(lines):raise ValueError("heredoc_unterminated")
        out.append("\n".join(block)+"\n")
        i+=1
    return out

def admitted(text):
    required=[
        "name: NVIDIA J11 Isolated V2 Bound Source Release",
        "branches: [main]",
        "ops/nvidia_j11_v2_bound_release_trigger.txt",
        SOURCE,BASE,CI,PREDECESSOR,
        "NVIDIA_API_KEY","secrets_store_secret",
        "CC_NVIDIA_DIAGNOSTIC_ENABLED","J11_RELEASE_TARGET_CAS_PREFLIGHT=PASS",
        "J11_JUST_BEFORE_DEPLOY_VERSION_CHANGED__SAFE_HALT",
        "production_admitted", "False",
        "NVIDIA_PROVIDER_CALLS=0",
    ]
    if not all(term in text for term in required):return False
    if "workflow_dispatch" in text:return False
    if "branches: [agent-fabric/" in text:return False
    if "private.github" in text:return False
    if "WRANGLER" in text.upper() and "--dry-run" in text and "deploy --config wrangler.bound.jsonc" not in text:
        return False
    return True

class ExactJ11OwnerReleasePreflight(unittest.TestCase):
    def setUp(self):self.text=WORKFLOW.read_text(encoding="utf8")

    def test_exact_source_release_held_only_by_mainline_reviewed_trigger(self):
        self.assertTrue(admitted(self.text))
        self.assertEqual(self.text.count("ref: "+SOURCE),1)
        self.assertNotIn("workflow_dispatch",self.text)

    def test_all_embedded_python_blocks_parse_without_execution(self):
        chunks=scripts(self.text)
        self.assertEqual(len(chunks),4)
        for i,src in enumerate(chunks):
            with self.subTest(script=i): ast.parse(src)

    def test_public_source_ci_read_does_not_reuse_other_repository_token(self):
        first=scripts(self.text)[0]
        self.assertIn("ci_request=Request(ci_url",first)
        self.assertIn("cc-j11-exact-public-source-run-attestor",first)
        ci_region=first.split("ci_request=Request(ci_url",1)[1].split("with urlopen(ci_request",1)[0]
        self.assertNotIn("Authorization",ci_region)
        self.assertNotIn("Bearer",ci_region)

    def test_no_implicit_provider_call_or_new_worker_config(self):
        self.assertNotIn("integrate.api.nvidia.com",self.text)
        self.assertIn("workers_dev",self.text)
        self.assertIn("preview_urls",self.text)
        self.assertIn("NVIDIA_BOUND_WORKER_REDEPLOY_READBACK=PASS",self.text)
        self.assertIn("J11_EXACT_V2_PREDECESSOR_READBACK=PASS",self.text)
        self.assertIn("J11_PUBLIC_SOURCE_CI_ATTESTATION=PASS",self.text)
        self.assertIn("J11_REVIEWED_PUBLIC_SOURCE_CI_NOT_ATTESTED",self.text)

    def test_changing_target_source_version_or_trigger_fails_contract(self):
        for old in [SOURCE,PREDECESSOR,CI,"ops/nvidia_j11_v2_bound_release_trigger.txt"]:
            with self.subTest(field=old):
                self.assertFalse(admitted(self.text.replace(old,"invalid-review-proof")))

    def test_distinct_source_release_requires_no_inference_admission(self):
        self.assertIn("J11_PROVIDER_INFERENCE=NOT_ADMITTED",self.text)
        self.assertIn("NVIDIA_PROVIDER_CALLS=0",self.text)
        self.assertIn("preserve_CC_NVIDIA_DIAGNOSTIC_ENABLED",self.text)


class ReleaseTransition(unittest.TestCase):
    def run_manifest_step(self, outcome="admitted", attempt="1"):
        parent, head = "a"*40, "b"*40
        deployment = "00000000-0000-4000-8000-000000000001"
        fields = {
            "reviewed_public_source_sha": SOURCE, "reviewed_public_source_ci_run": CI,
            "expected_predecessor_version_id": PREDECESSOR,
            "expected_predecessor_deployment_id": deployment,
            "approval_scope": "existing_private_j11_v2_fixed_source_release_only",
            "existing_worker": "cc-shared-nvidia-inference",
            "preserve_bound_NVIDIA_API_KEY_secrets_store_reference": "true",
            "preserve_CC_NVIDIA_DIAGNOSTIC_ENABLED": "0",
            "workers_dev": "false", "preview_urls": "false",
            "private_user_data_or_model_response_export": "false",
            "no_broker_device_root_customer_actions": "true",
        }
        if outcome == "no_exact_deployment":
            del fields["expected_predecessor_deployment_id"]
        raw = "\n".join(k+"="+v for k,v in fields.items()).encode()
        seen = []

        def fake(req, timeout):
            seen.append(req.full_url)
            if req.full_url.endswith("?ref="+parent):
                if outcome == "previous_exists":
                    return io.BytesIO(b'{}')
                status = 403 if outcome == "previous_forbidden" else 404
                raise HTTPError(req.full_url,status,"redacted",None,None)
            if req.full_url.endswith("?ref="+head):
                return io.BytesIO(json.dumps({"content":base64.b64encode(raw).decode()}).encode())
            self.assertNotIn("Authorization", req.headers)
            return io.BytesIO(json.dumps({
                "id": int(CI), "head_sha": SOURCE, "status": "completed",
                "conclusion": "success", "event": "push",
                "path": ".github/workflows/nvidia-j11-private-source-contract.yml",
                "repository": {"full_name": "XoticHaze/research-compute-public-"},
            }).encode())

        with TemporaryDirectory() as d:
            event = pathlib.Path(d,"event")
            env = pathlib.Path(d,"env")
            event.write_text(json.dumps({
                "ref": "refs/heads/main", "after": head, "before": parent,
                "forced": outcome == "forced", "commits": [{"id": head}],
            }))
            expected = {
                "forced": "NOT_EXACT_ORDINARY_MAIN_PUSH",
                "previous_exists": "RELEASE_MARKER_PREVIOUSLY_PRESENT",
                "previous_forbidden": "RELEASE_MARKER_PREVIOUS_TREE_UNVERIFIED",
                "no_exact_deployment": "EXACT_REVIEWED_PROVIDER_DEPLOYMENT_ID_REQUIRED",
            }.get(outcome)
            if attempt != "1":
                expected = "RELEASE_MARKER_REPLAY_DENIED"
            with patch.dict(os.environ, {"GITHUB_SHA": head, "GITHUB_RUN_ATTEMPT": attempt,
                    "GITHUB_EVENT_PATH": str(event), "GITHUB_ENV": str(env),
                    "GITHUB_API_READ_TOKEN": "mock-read-token"}, clear=True), patch(
                        "urllib.request.urlopen", side_effect=fake):
                script = scripts(WORKFLOW.read_text())[0]
                if expected:
                    with self.assertRaisesRegex(SystemExit, expected):
                        exec(script,{})
                    self.assertFalse(env.exists())
                else:
                    exec(script,{})
                    self.assertEqual(env.read_text(),"J11_REVIEWED_PREDECESSOR_DEPLOYMENT="+deployment+"\n")
            return seen

    def test_first_push_with_verified_before_after_requires_no_commit_file_list(self):
        self.assertEqual(len(self.run_manifest_step()),3)

    def test_replay_and_unverified_previous_tree_hold_before_provider_work(self):
        self.assertEqual(self.run_manifest_step(attempt="2"),[])
        for kind, count in (("forced",0),("previous_exists",1),("previous_forbidden",1),
                            ("no_exact_deployment",2)):
            with self.subTest(kind=kind):
                self.assertEqual(len(self.run_manifest_step(kind)),count)

if __name__=="__main__": unittest.main()
