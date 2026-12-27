import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from bootstrap import CANDIDATE, MODEL
from bridge import PORT, make_server
from cli import successful
from engine import SERUM, SURVEY, generate, verify_sources
from replay import capture, compare, consistent, head, rpc


class NativeTests(unittest.TestCase):
    def setUp(self):
        ctx = tempfile.TemporaryDirectory()
        self.addCleanup(ctx.cleanup)
        self.root = Path(ctx.name)

    def test_lean_real(self):
        result = verify_sources(generate(SURVEY, "SurveyDesk", self.root))
        self.assertEqual((result["checked"], result["fields"]), (2, 3))
        self.assertEqual(result["status"], "checked")
        self.assertEqual(len(result["theorems"]), 2)
        self.assertTrue(CANDIDATE.read_bytes().startswith(b"\x7fELF"))
        self.assertEqual(json.loads(MODEL.read_text())["program_id"], SERUM)

    def test_admitted_and_broken_proofs(self):
        path = generate(SURVEY, "SurveyDesk", self.root)
        f = path / "Proofs.lean"
        text = f.read_text()
        for bad in ("sorry", "exact False.elim False"):
            f.write_text(text.replace("exact ⟨rfl, hp0⟩", bad, 1))
            with self.assertRaisesRegex(ValueError, "admitted|lean exited"):
                verify_sources(path)

    def test_zero_and_inventory(self):
        path = generate(SURVEY, "SurveyDesk", self.root)
        (path / "Proofs.lean").write_text("")
        with self.assertRaisesRegex(ValueError, "inventory"):
            verify_sources(path)
        f = path / "Report.json"
        report = json.loads(f.read_bytes())
        report["proofs"]["fields_with_theorem"] = 0
        f.write_text(json.dumps(report))
        self.assertFalse(successful({"proof": verify_sources(path)}))

    def test_reference_is_real(self):
        data = capture(SERUM, self.root, archive=True)
        self.assertEqual(data["signatures"], 7841)
        self.assertEqual(data["rpcTransactions"], 0)
        with self.assertRaisesRegex(ValueError, "distinct"):
            compare(self.root, data, (self.root / "original.so").read_bytes())

    def test_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "Read-only"):
            rpc("sendTransaction")
        with (
            patch("replay.rpc", return_value="devnet"),
            self.assertRaisesRegex(ValueError, "mainnet-beta"),
        ):
            capture(SERUM, self.root)
        with (
            patch("replay.rpc", return_value=[]),
            self.assertRaisesRegex(ValueError, "anchor|archive"),
        ):
            head(SERUM, {"signature": "old"}, 100)
        s = {"signature": "one", "confirmationStatus": "finalized", "slot": 200}
        with (
            patch("replay.rpc", return_value=[s, s]),
            self.assertRaisesRegex(ValueError, "repeated"),
        ):
            head(SERUM, None, 3)
        with (
            patch("replay.rpc", return_value=[s]),
            self.assertRaisesRegex(ValueError, "partial"),
        ):
            head(SERUM, None, 0)
        with patch("replay.rpc", return_value=[s, dict(s, signature="two", slot=192)]):
            self.assertEqual(head(SERUM, {"signature": "two", "slot": 192}, 10), [s])
        with self.assertRaisesRegex(ValueError, "only"):
            capture(
                "Survey1111111111111111111111111111111111111", self.root, archive=True
            )

    def test_incomplete_and_skeleton_reports_are_not_matches(self):
        good = {
            "transactions": 1,
            "skipped_deployment": 1,
            "skipped_missing": 0,
            "earlier": 0,
            "ab_match": 1,
            "ab_known_gap": 0,
            "skeleton_paths": {},
            "divergences": [],
            "variant_divergences": [],
        }
        self.assertTrue(consistent(good, 2))
        self.assertFalse(consistent(good, 3))
        for k, v in [
            ("skeleton_paths", {"error": 1}),
            ("skipped_missing", 1),
            ("ab_match", 0),
            ("earlier", 1),
            ("ab_known_gap", 1),
        ]:
            self.assertFalse(consistent(dict(good, **{k: v}), 2))
        self.assertFalse(successful({"replay": {"status": "differences"}}))

    def test_loopback_access(self):
        calls = []
        server = make_server(lambda cb: calls.append(1), "session")
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def send(origin="https://lamoo.app", key="session", path="/run", body=b""):
            c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=5)
            c.request("POST", path, body, {"Origin": origin, "X-Lab-Key": key})
            r = c.getresponse()
            c.close()
            return r.status

        self.assertEqual(send(origin="https://other.invalid"), 403)
        self.assertEqual(send(key="invalid"), 403)
        self.assertEqual(send(path="/run?model=other"), 403)
        self.assertEqual(send(body=b"{}"), 400)
        self.assertFalse(calls)
        self.assertEqual(send(), 200)
        thread.join(0.15)
        self.assertEqual(calls, [1])


if __name__ == "__main__":
    unittest.main()
