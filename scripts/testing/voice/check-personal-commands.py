"""Run with the Windows owner-voice environment. No recordings or microphone."""
from pathlib import Path
import io
import runpy
import unittest

import numpy as np

adapter = runpy.run_path(str(Path(__file__).resolve().parents[3] / "Backend/adapters/owner_voice.py"))
candidate = adapter["candidate"]
distance = adapter["distance"]
command_audio = adapter["command_audio"]


class PersonalCommands(unittest.TestCase):
    def setUp(self):
        self.patterns = {}
        for index, name in enumerate(adapter["COMMANDS"]):
            frames = np.tile(np.eye(32)[index], (80, 1))
            self.patterns[name] = [frames, frames.copy()]

    def test_known_and_unrelated(self):
        for name, pair in self.patterns.items():
            self.assertEqual(candidate(pair[0], self.patterns), name)
        self.assertIsNone(candidate(np.tile(np.eye(32)[8], (80, 1)), self.patterns))

    def test_competing_apps_or_unreliable_reference(self):
        a = self.patterns["discord"][0]
        self.patterns["spotify"] = [a, a]
        self.assertIsNone(candidate(a, self.patterns))
        self.patterns["spotify"] = [a, self.patterns["chrome"][0]]
        self.patterns["discord"] = self.patterns["spotify"]
        self.assertIsNone(candidate(a, self.patterns))

    def test_one_utterance_only(self):
        speech = np.ones(16000)
        self.assertIsNone(command_audio(None))
        self.assertIsNone(command_audio(np.zeros(16000)))
        self.assertIsNone(command_audio(np.r_[speech, np.zeros(8000), speech]))
        self.assertGreater(len(command_audio(np.r_[speech, np.zeros(8000)])), 15000)

    def test_confirmation_needs_an_unambiguous_prefix_and_full_phrase(self):
        yes = self.patterns["discord"][0]
        no = self.patterns["chrome"][0]
        decision = adapter["affirmative"]
        self.assertTrue(decision(yes, [yes]*3, [no]*3))
        self.assertFalse(decision(no, [yes]*3, [no]*3))
        self.assertFalse(decision(yes, [yes]*3, [yes]*3))
        self.assertFalse(decision(yes[:30], [yes]*3, [no]*3))
        self.assertFalse(decision(np.vstack([no[:12], yes[12:]]), [yes]*3, [no]*3))

    def test_separated_negation_is_not_trimmed_into_permission(self):
        phrase = np.ones(16000)
        separated = np.r_[np.ones(3200), np.zeros(8000), phrase]
        self.assertIsNone(adapter["confirmation_clip"](separated))
        self.assertIsNone(adapter["confirmation_clip"](separated[::-1].copy()))

    def test_worker_rejects_truncated_or_unknown_requests(self):
        for raw in [b"bad", bytes([2, 64, 0, 0, 0]), bytes([0, 60, 0, 0, 0]), bytes([1, 0, 0, 0, 0])]:
            with self.assertRaises(ValueError):
                adapter["serve"](None, None, io.BytesIO(raw))

    def test_vectorized_distance_matches_reference(self):
        rng = np.random.default_rng(91)
        for n, m in [(44, 70), (70, 56), (82, 82)]:
            a, b = (rng.normal(size=(size, 32)) for size in (n, m))
            a /= np.linalg.norm(a, axis=1, keepdims=True)
            b /= np.linalg.norm(b, axis=1, keepdims=True)
            dp = np.full((n+1, m+1), np.inf)
            dp[0, 0] = 0
            for i in range(n):
                for j in range(m):
                    if abs(i/n - j/m) < .28:
                        dp[i+1, j+1] = 1 - a[i] @ b[j] + min(
                            dp[i, j], dp[i, j+1] + .04, dp[i+1, j] + .04)
            self.assertAlmostEqual(distance(a, b), dp[n, m]/max(n, m), places=12)


if __name__ == "__main__":
    unittest.main()
