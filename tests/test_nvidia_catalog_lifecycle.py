import importlib.util
from datetime import datetime,timezone,timedelta
from pathlib import Path
import unittest
spec=importlib.util.spec_from_file_location("lifecycle",Path(__file__).resolve().parents[1]/"scripts/nvidia_catalog_lifecycle.py")
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
class LifecycleTests(unittest.TestCase):
    def test_delta(self):
        now=datetime(2026,11,27,tzinfo=timezone.utc)
        c={"catalog_http":200,"calls":1,"observed_at":now.isoformat(),"catalog_model_ids":["a1/old","a1/new","a1/nonchat"],"eligible_model_ids":["a1/old","a1/new"]}
        rows=[{"model":"a1/old","task":t,"at":now.isoformat(),"run":1,"job":2,"http":200,"latency_ms":100,"passed":True} for t in m.TASKS]
        rows+=[{**rows[0],"model":"a1/gone"}]
        out=m.project(c,rows,now,True)
        self.assertEqual([r["model"] for r in out["benchmark_due"]],["a1/new"])
        self.assertEqual(out["not_in_current_catalog"],["a1/gone"])
        self.assertEqual(out["ranked_assist_candidates"][0]["model"],"a1/old")
        self.assertFalse(out["activation_authorized"])
    def test_stale(self):
        now=datetime(2026,11,27,tzinfo=timezone.utc)
        c={"catalog_http":200,"calls":1,"observed_at":(now-timedelta(days=2)).isoformat(),"catalog_model_ids":[],"eligible_model_ids":[]}
        with self.assertRaises(ValueError):m.project(c,[],now,True)

    def test_select_only_due_pairs(self):
        c={"eligible_model_ids":["a1/one","a1/two","a1/three","a1/four","a1/five"]}
        plan={"history_complete":True,"benchmark_due":[{"model":x} for x in ("a1/one","a1/two","a1/three","a1/five")]}
        self.assertEqual(m.select_due_batches(c,plan),[0,2])
        plan["history_complete"]=False
        self.assertEqual(m.select_due_batches(c,plan),[])

    def test_vision_separate_and_weekly(self):
        now=datetime(2026,12,24,tzinfo=timezone.utc)
        model=m.VISION_MODELS[1]
        c={"catalog_http":200,"calls":1,"observed_at":now.isoformat(),"catalog_model_ids":[model],"eligible_model_ids":[model]}
        row={"model":model,"task":"vision","at":now.isoformat(),"run":1,"job":2,"http":200,"latency_ms":200,"passed":True,"format_valid":True}
        out=m.project(c,[row],now,True)
        self.assertEqual(out["ranked_vision_candidates"][0]["model"],model)
        self.assertEqual(out["ranked_assist_candidates"],[])
        self.assertEqual(out["benchmark_due"][0]["model"],model)
        self.assertFalse(m.select_due_vision(out))
        stale={**row,"at":(now-timedelta(days=7)).isoformat()}
        result=m.project(c,[stale],now,True)
        self.assertTrue(m.select_due_vision(result))
        self.assertFalse(result["ranked_vision_candidates"])
        self.assertFalse(m.select_due_vision(m.project(c,[stale],now,False)))
        self.assertFalse(m.project(c,[{**row,"format_valid":False}],now,True)["ranked_vision_candidates"])
