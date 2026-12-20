import copy
from contextlib import redirect_stdout
import io
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from urllib.error import HTTPError
from unittest.mock import patch

import nvidia_worker_readback as cli
from nvidia_worker_readback import BASE, MAX, Held, NoRedirect, bound_store, fixed_get, inspect

DEP = "00000000-0000-4000-8000-000000000001"
VER = "00000000-0000-4000-8000-000000000002"
OTHER = "00000000-0000-4000-8000-000000000003"
STORE = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"


def packet():
    return {
        "deployments": {"deployments": [{"id": DEP, "versions": [{"version_id": VER, "percentage": 100}]}]},
        "versions/" + VER: {
            "id": VER, "metadata": {"author_email": "private@example.invalid"},
            "resources": {"bindings": [
                {"name": "NVIDIA_API_KEY", "type": "secrets_store_secret",
                 "store_id": STORE, "secret_name": "NVIDIA_API_KEY"},
                {"name": "CC_NVIDIA_DIAGNOSTIC_ENABLED", "type": "plain_text", "text": "0"}]}},
        "subdomain": {"enabled": False, "previews_enabled": False, "preview_url_suffix": "not-for-output"},
    }


class Snapshot(unittest.TestCase):
    def test_stable_receipt_uses_literal_active_version_and_redacts_provider_details(self):
        captures = []
        def get(k):
            captures.append(k)
            return packet()[k]
        x = inspect(get, VER, DEP)
        self.assertEqual(captures, ["deployments", "versions/" + VER, "subdomain", "deployments"])
        self.assertEqual((x["deployment_id"], x["active_version_id"]), (DEP, VER))
        self.assertFalse(x["source_content_attested"])
        self.assertFalse(x["custom_ingress_attested"])
        for private in (STORE,"example.invalid","not-for-output"):
            self.assertNotIn(private, json.dumps(x))

    def test_same_version_repromotion_is_not_same_deployment(self):
        p = packet()
        with self.assertRaisesRegex(Held, "ACTIVE_DEPLOYMENT_DIFFERS"):
            inspect(p.__getitem__, VER, OTHER)
        with self.assertRaisesRegex(Held, "ACTIVE_VERSION_DIFFERS"):
            inspect(p.__getitem__, OTHER, DEP)

    def test_concurrent_repromotion_between_reads_rejected(self):
        p = packet()
        drift = copy.deepcopy(p["deployments"])
        drift["deployments"][0]["id"] = OTHER
        obs = iter([p["deployments"], drift])
        with self.assertRaisesRegex(Held, "DEPLOYMENT_CHANGED_DURING_READ"):
            inspect(lambda k: next(obs) if k == "deployments" else p[k], VER, DEP)

    def test_split_traffic_and_mismatched_details_fail_closed(self):
        p = packet()
        p["deployments"]["deployments"][0]["versions"].append({"version_id": OTHER, "percentage": 0})
        with self.assertRaisesRegex(Held, "NOT_SINGLE_FULL_TRAFFIC_VERSION"):
            inspect(p.__getitem__)
        p = packet()
        p["versions/" + VER]["id"] = OTHER
        with self.assertRaisesRegex(Held, "VERSION_DETAIL_IDENTITY_MISMATCH"):
            inspect(p.__getitem__)

    def test_active_secret_store_must_match_ephemeral_deploy_binding(self):
        p = packet()
        with TemporaryDirectory() as d:
            manifest = Path(d, "wrangler.bound.jsonc")
            cfg = {"name": "cc-shared-nvidia-inference", "workers_dev": False,
                   "preview_urls": False, "vars": {"CC_NVIDIA_DIAGNOSTIC_ENABLED": "0"},
                   "secrets_store_secrets": [{"binding": "NVIDIA_API_KEY",
                                             "secret_name": "NVIDIA_API_KEY", "store_id": STORE}]}
            manifest.write_text(json.dumps(cfg))
            self.assertNotIn(STORE, json.dumps(inspect(p.__getitem__, expected_store=bound_store(manifest))))
            cfg["secrets_store_secrets"][0]["store_id"] = "ffffffffffffffffffffffffffffffff"
            manifest.write_text(json.dumps(cfg))
            with self.assertRaisesRegex(Held, "SECRET_STORE_DIFFERS_FROM_BOUND_CONFIG"):
                inspect(p.__getitem__, expected_store=bound_store(manifest))
            cfg["workers_dev"] = True
            manifest.write_text(json.dumps(cfg))
            with self.assertRaisesRegex(Held, "EPHEMERAL_BOUND_CONFIG_INVALID"):
                bound_store(manifest)

    def test_unknown_or_enabled_preview_and_untrusted_binding_fail_closed(self):
        cases = [
            ("subdomain", "previews_enabled", True, "PREVIEW_NOT_DISABLED"),
            ("subdomain", "previews_enabled", None, "PREVIEW_NOT_DISABLED"),
            ("subdomain", "enabled", True, "PREVIEW_NOT_DISABLED"),
        ]
        for leaf, key, value, reason in cases:
            with self.subTest(key=key, value=value):
                p = packet()
                p[leaf][key] = value
                with self.assertRaisesRegex(Held, reason):
                    inspect(p.__getitem__)
        for i, key, value, reason in [
            (0, "store_id", "not-a-reference", "SECRET_STORE_REFERENCE"),
            (0, "type", "secret_text", "SECRET_STORE_REFERENCE"),
            (0, "name", "CC_NVIDIA_DIAGNOSTIC_ENABLED", "BINDING_SET_CHANGED"),
            (1, "text", "1", "DIAGNOSTIC_NOT_DISABLED"),
        ]:
            with self.subTest(i=i, key=key):
                p = packet()
                p["versions/" + VER]["resources"]["bindings"][i][key] = value
                with self.assertRaisesRegex(Held, reason):
                    inspect(p.__getitem__)


class Reply(io.BytesIO):
    status = 200


class Client(unittest.TestCase):
    def test_only_fixed_gets_and_no_redirect(self):
        seen = []
        class Fake:
            def open(self, req, timeout):
                seen.append((req.get_method(), req.full_url, timeout, req.get_header("Authorization")))
                return Reply(b'{"success":true,"result":{}}')
        get = fixed_get("fake-bearer", Fake())
        get("deployments")
        get("versions/" + VER)
        get("subdomain")
        for k in ["settings", "../accounts", "versions/latest", "versions/"+VER+"?include=modules"]:
            with self.assertRaisesRegex(Held,"UNAPPROVED_ENDPOINT"):
                get(k)
        self.assertEqual(seen, [("GET", BASE+"/"+k,12,"Bearer fake-bearer")
                                for k in ["deployments","versions/"+VER,"subdomain"]])
        self.assertIsNone(NoRedirect().redirect_request(None,None,302,None,None,"https://unapproved.invalid"))

    def test_unexpected_raw_payload_never_is_echoed(self):
        cases = [
            (b"x"* (MAX+1), "METADATA_TOO_LARGE"),
            (b'{"success":true,"result":{"id":"one","id":"two"}}',"READ_OR_JSON_ERROR"),
            (b'{"success":false,"errors":[{"message":"hidden upstream body"}]}',"NOT_ATTESTED"),
        ]
        for payload, reason in cases:
            with self.subTest(reason=reason):
                class Fake:
                    def open(self, *args, **kwargs):
                        return Reply(payload)
                with self.assertRaisesRegex(Held, reason):
                    fixed_get("fake-bearer", Fake())("deployments")
        class Forbidden:
            def open(self, *args, **kwargs):
                raise HTTPError(BASE,403,"hidden upstream details",None,None)
        with self.assertRaisesRegex(Held, "^PROVIDER_HTTP_403$"):
            fixed_get("fake-bearer",Forbidden())("deployments")

    def test_public_audit_entrypoint_matches_but_never_publishes_identifiers(self):
        buf = io.StringIO()
        with (patch.dict(os.environ, {"CLOUDFLARE_ACCOUNT_ID": cli.ACCOUNT,
                                     "CLOUDFLARE_API_TOKEN": "fake-bearer"}, clear=True),
              patch("sys.argv", ["readback", "--redact-identities", "--expected-version", VER]),
              patch.object(cli, "fixed_get", return_value=packet().__getitem__),
              redirect_stdout(buf)):
            self.assertEqual(cli.main(), 0)
        text = buf.getvalue()
        obs = json.loads(text)
        self.assertTrue(obs["expected_active_version_matched"])
        for private in (DEP, VER, STORE, cli.ACCOUNT, "fake-bearer"):
            self.assertNotIn(private, text)
