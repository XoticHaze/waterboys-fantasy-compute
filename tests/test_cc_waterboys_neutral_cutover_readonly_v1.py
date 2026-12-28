import contextlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from scripts import cc_waterboys_neutral_cutover_readonly_v1 as p


class ReadinessTests(unittest.TestCase):
    def test_unconfigured_makes_no_call(self):
        with patch.object(p, "urlopen") as op:
            self.assertFalse(p.summarize("")["configured"])
            op.assert_not_called()

    def test_fixed_get_only_and_no_secret_or_id_in_receipt(self):
        calls = []
        class Reply:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, *a):
                return json.dumps({"success": True, "result": {"id": p.HISTORICAL_WATERBOYS_ID,"status": "active"}}).encode()
        def open_(req, timeout):
            self.assertEqual(req.get_method(), "GET")
            self.assertIn(req.full_url.removeprefix(p.API), p.ALLOWED)
            self.assertEqual(req.get_header("Authorization"), "Bearer mock-only-secret")
            calls.append(req.full_url)
            return Reply()
        with patch.object(p, "urlopen", side_effect=open_):
            result = p.summarize("mock-only-secret")
        self.assertEqual(result["identity_class"], "HISTORICAL_WATERBOYS_MATCH")
        self.assertTrue(result["waterboys_wrangler_reads_ready"])
        self.assertFalse(result["neutral_get_denial_observed"])
        self.assertNotIn("mock-only-secret", json.dumps(result))
        self.assertNotIn(p.HISTORICAL_WATERBOYS_ID, json.dumps(result))
        self.assertEqual(len(calls), 1+len(p.CHECKS))

    def test_scoped_worker_read_is_not_wrangler_proof(self):
        def read(token, path, identity=False):
            if identity:
                return 403, None
            if path == p.CHECKS["original_workers_subdomain"]:
                return 403, None
            return (403 if path.startswith("/accounts/"+p.NEUTRAL) else 200), None
        with patch.object(p, "read", side_effect=read):
            r = p.summarize("mock-only-secret")
        self.assertFalse(r["waterboys_wrangler_reads_ready"])
        self.assertFalse(r["nvidia_wrangler_reads_ready"])
        self.assertTrue(r["original_access_reads_ready"])
        self.assertTrue(r["neutral_get_denial_observed"])

    def test_http_200_without_success_is_not_ready(self):
        class Reply:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, *a): return b'{"success":false}'
        with patch.object(p, "urlopen", return_value=Reply()):
            result = p.summarize("mock-only-secret")
        self.assertFalse(result["waterboys_wrangler_reads_ready"])
        self.assertFalse(result["original_access_reads_ready"])
        self.assertEqual(result["identity_class"], "UNVERIFIED")

    def test_redirects_are_never_followed(self):
        self.assertIsNone(p.NoRedirect().redirect_request(None, None, 302, "", {}, "https://untrusted.invalid/"))

    def test_bad_account_or_path_fails_before_network(self):
        with patch.object(p, "urlopen") as op, patch.dict(os.environ, {"CC_CF_ORIGINAL_ACCOUNT":p.NEUTRAL}):
            with self.assertRaisesRegex(SystemExit, "ORIGINAL_ACCOUNT_MISMATCH"):
                p.main()
            with self.assertRaises(ValueError):
                p.read("mock", "/accounts/unknown")
            op.assert_not_called()

    def test_receipt_cannot_claim_deployment_or_write_denial(self):
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, {
            "CC_CF_ORIGINAL_ACCOUNT":p.ORIGINAL,
            "CC_WATERBOYS_CUTOVER_RECEIPT":str(Path(temp)/"r.json"),
            "CC_CF_R2_TOKEN":"","CC_CF_LEGACY_TOKEN":"",
        }, clear=True), contextlib.redirect_stdout(io.StringIO()):
            p.main()
            result = json.loads((Path(temp)/"r.json").read_text())
        self.assertFalse(result["write_denial_proven"])
        self.assertFalse(result["deployment_proven"])
        self.assertFalse(result["release_admitted"])
        self.assertEqual(result["cloudflare_mutations"], 0)


if __name__ == "__main__":
    unittest.main()
