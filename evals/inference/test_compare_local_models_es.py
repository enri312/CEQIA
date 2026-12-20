"""Regression tests for the Spanish comparison, without a GPU or personal data."""
import json
import runpy
import threading
import unittest
from pathlib import Path
from unittest.mock import Mock

bench = runpy.run_path(str(Path(__file__).with_name("compare-local-models-es.py")))


class ComparisonTests(unittest.TestCase):
    def setUp(self):
        self.cases = {case["id"]: case for case in bench["make_cases"]()}

    def test_same_bank_and_neutral_sampling(self):
        self.assertEqual(len(self.cases), 42)
        for case in self.cases.values():
            self.assertEqual(bench["sampling"](case["group"], False, False), {"temperature": 0})
            if "expected" in case:
                answer = "RESULTADO " + json.dumps(case["expected"])
                self.assertEqual(bench["judge"](case, answer, "stop"), (True, None))
                self.assertFalse(bench["judge"](case, answer, "length")[0])

    def test_liquid_settings_are_opt_in(self):
        sample = bench["sampling"]
        self.assertEqual(sample("varianza-2", False, True),
                         {"temperature": 1.0, "top_p": 0.95, "top_k": 20})
        self.assertEqual(sample("memoria", False, True),
                         {"temperature": 0.1, "top_k": 50, "repeat_penalty": 1.1})
        self.assertEqual(sample("memoria", True, False),
                         {"temperature": 1.0, "top_p": 0.95, "min_p": 0.0})

    def test_wrong_steps_and_ambiguous_results_fail(self):
        case = self.cases["V1-1"]
        answer = "RESULTADO " + json.dumps(case["expected"])
        for bad in [answer + "\ntexto", answer + "\n" + answer,
                    json.dumps(dict(case["expected"], divisor=True)),
                    json.dumps(dict(case["expected"], sumaCuadrados=0))]:
            self.assertFalse(bench["judge"](case, bad, "stop")[0])

    def test_all_and_only_supporting_cards(self):
        case = self.cases["M9"]
        for refs, ok in [(["F3", "F1"], True), (["F1"], False), (["F1", "F2", "F3"], False)]:
            answer = json.dumps(dict(case["expected"], fichas=refs))
            self.assertEqual(bench["judge"](case, answer, "stop")[0], ok)
        self.assertFalse(bench["judge"](self.cases["M5"], '{"dato":"no consta","fichas":["F1"]}', "stop")[0])

    def test_ceqia_retrieval_excludes_private_cards_and_requires_abstention(self):
        rows = bench["retrieval_cases"]()
        self.assertEqual(len(rows), 20)
        self.assertEqual(sum(c["expected"] == "No consta" for c in rows), 8)
        for case in rows:
            self.assertEqual(len(case["forbidden"]), 4)
            self.assertFalse(any(code in case["question"] for code in case["forbidden"]))
            self.assertTrue(bench["judge"](case, case["expected"], "stop")[0])
            self.assertFalse(bench["judge"](case, "OTRO-32 [F1]", "stop")[0])

    def test_guard_stops_owned_engine_on_limit_or_lost_sensor(self):
        for lines in [["420", "3900"], ["420", "N/A"], ["420"]]:
            engine = Mock()
            engine.poll.return_value = None
            limit = threading.Event()
            bench["monitor_gpu"](Mock(stdout=lines), [], limit, [engine], threading.Event())
            self.assertTrue(limit.is_set())
            engine.terminate.assert_called_once()

    def test_normal_monitor_shutdown(self):
        finished = threading.Event()
        finished.set()
        limit = threading.Event()
        values = []
        bench["monitor_gpu"](Mock(stdout=["450", "3899"]), values, limit, [None], finished)
        self.assertEqual(values, [450, 3899])
        self.assertFalse(limit.is_set())


if __name__ == "__main__":
    unittest.main()
