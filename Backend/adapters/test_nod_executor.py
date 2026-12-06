import hashlib
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from nod_executor import MAX_FILE_BYTES, MAX_RESULTS, TOOLS, NodAgent, NodSecurityError


class NodWorkspaceTests(unittest.TestCase):
    def setUp(self):
        cache = (Path(__file__).resolve().parents[2] / "runtime/cache").resolve()
        self.temp = tempfile.TemporaryDirectory(prefix="nod-read-only-", dir=cache)
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.assertEqual(self.base.parent, cache)
        self.root = self.base / "workspace"
        self.root.mkdir()
        (self.root / "carpeta").mkdir()
        self.text = "Un documento en español."
        (self.root / "carpeta/nota.md").write_text(self.text, encoding="utf-8")
        (self.base / "outside.txt").write_text("ficticio", encoding="utf-8")
        self.agent = NodAgent(self.root)

    def test_reads_only_approved_document_types_and_hashes_content(self):
        result = self.agent.dispatch_tool("read_file", {"subpath": "carpeta/nota.md"})
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["file"]["content"], self.text)
        self.assertEqual(result["file"]["sha256"], hashlib.sha256(self.text.encode()).hexdigest())
        (self.root / "photo.png").write_bytes(b"fake-image")
        self.assertEqual(self.agent.dispatch_tool("read_file", {"subpath": "photo.png"})["status"], "error")

    def test_lists_and_searches_relative_paths(self):
        result = self.agent.dispatch_tool("list_dir", {})
        self.assertEqual(result["entries"], [{"path": "carpeta", "type": "directory"}])
        result = self.agent.dispatch_tool("search_files", {"pattern": "*.MD"})
        self.assertEqual(result["entries"], [{"path": "carpeta/nota.md", "type": "file"}])

    def test_rejects_paths_outside_and_ambiguous_windows_names(self):
        for path in ("../outside.txt", str(self.base / "outside.txt"), "carpeta/../x.txt", "carpeta\\nota.md",
                     ".git/config.txt", "C:nota.txt", "nota.md:oculto", "NUL.txt", "nota.md.", "nota.md "):
            with self.subTest(path=path):
                result = self.agent.dispatch_tool("read_file", {"subpath": path})
                self.assertEqual(result["status"], "error")

    def test_file_size_and_catalog_are_bounded(self):
        (self.root / "grande.txt").write_bytes(b"a" * (MAX_FILE_BYTES + 1))
        self.assertEqual(self.agent.dispatch_tool("read_file", {"subpath": "grande.txt"})["status"], "error")
        for index in range(MAX_RESULTS + 1):
            (self.root / f"sample-{index}.txt").touch()
        result = self.agent.dispatch_tool("search_files", {"pattern": "sample-*.txt"})
        self.assertTrue(result["limit_reached"])
        self.assertEqual(len(result["entries"]), MAX_RESULTS)

    def test_search_limits_work_even_when_there_are_no_matches(self):
        for index in range(4):
            (self.root / f"sample-{index}.txt").touch()
        with patch("nod_executor.MAX_VISITED", 3):
            result = self.agent.dispatch_tool("search_files", {"pattern": "*.md"})
        self.assertTrue(result["limit_reached"])
        self.assertEqual(result["entries"], [])

    def test_hard_link_is_neither_listed_nor_read(self):
        os.link(self.base / "outside.txt", self.root / "link.txt")
        self.assertEqual(self.agent.dispatch_tool("search_files", {"pattern": "link.txt"})["entries"], [])
        self.assertEqual(self.agent.dispatch_tool("read_file", {"subpath": "link.txt"})["status"], "error")

    def test_symlink_directory_is_neither_listed_nor_read(self):
        link = self.root / "linked"
        try:
            link.symlink_to(self.base, target_is_directory=True)
        except OSError as error:
            self.skipTest(f"Este equipo no permite crear enlaces simbólicos: {error}")
        self.addCleanup(lambda: link.rmdir() if os.name == "nt" else link.unlink())
        self.assertNotIn("linked", [entry["path"] for entry in self.agent.dispatch_tool("list_dir", {})["entries"]])
        self.assertEqual(self.agent.dispatch_tool("read_file", {"subpath": "linked/outside.txt"})["status"], "error")
        with self.assertRaises(NodSecurityError):
            NodAgent(link)

    def test_rejects_a_replaced_file_before_reading(self):
        path = self.root / "carpeta/nota.md"
        real_open = os.open

        def replace_then_open(file, flags):
            path.rename(path.with_name("original.md"))
            path.write_text("otra nota", encoding="utf-8")
            return real_open(file, flags)

        with patch("nod_executor.os.open", side_effect=replace_then_open):
            self.assertEqual(self.agent.dispatch_tool("read_file", {"subpath": "carpeta/nota.md"})["status"], "error")

    def test_requires_an_independent_approval_for_each_action(self):
        self.assertEqual(set(TOOLS), {"list_dir", "read_file", "search_files", "write_file",
                                     "move_file", "delete_file", "execute_terminal"})
        for tool in ("write_file", "move_file", "delete_file", "execute_terminal"):
            self.assertEqual(self.agent.dispatch_tool(tool, {})["status"], "approval_required")
        request = {"subpath": "nueva.md", "content": "ficticio"}
        forged = {**request, "approved_tool": "write_file"}
        self.assertEqual(self.agent.dispatch_tool("write_file", forged)["status"], "approval_required")
        self.assertEqual(self.agent.dispatch_tool("write_file", request, approved_tool="delete_file")["status"], "approval_required")
        self.assertFalse((self.root / "nueva.md").exists())
        self.assertEqual(self.agent.dispatch_tool("write_file", request, approved_tool="write_file")["status"], "ok")
        self.assertEqual(self.agent.dispatch_tool("delete_file", {"subpath": "nueva.md"})["status"], "approval_required")
        self.assertTrue((self.root / "nueva.md").is_file())

    def test_rejects_unexpected_arguments(self):
        for args in ({}, [], {"subpath": 12}, {"subpath": "carpeta/nota.md", "root": str(self.base)}):
            self.assertEqual(self.agent.dispatch_tool("read_file", args)["status"], "error")

    def test_writes_and_only_replaces_with_explicit_overwrite(self):
        request = {"subpath": "carpeta/nota.md", "content": "nota actualizada"}
        call = lambda **args: self.agent.dispatch_tool("write_file", args, approved_tool="write_file")
        path = self.root / "carpeta/nota.md"
        self.assertEqual(call(**request)["status"], "error")
        self.assertEqual(path.read_text(encoding="utf-8"), self.text)
        self.assertEqual(call(**request, overwrite=True)["status"], "ok")
        self.assertEqual(path.read_text(encoding="utf-8"), "nota actualizada")
        self.assertEqual(call(subpath="../outside.txt", content="otro", overwrite=True)["status"], "error")
        self.assertEqual(call(subpath="/outside.txt", content="otro")["status"], "error")
        self.assertEqual(call(subpath="grande.txt", content="a" * (MAX_FILE_BYTES + 1))["status"], "error")
        self.assertEqual(list((self.root / "carpeta").glob(".nod-*")), [])

    def test_move_preserves_existing_destination_and_refuses_escape(self):
        src = "carpeta/nota.md"
        (self.root / "existente.md").write_text("original", encoding="utf-8")
        for target in ("existente.md", "../outside.txt", "/otro.md"):
            result = self.agent.dispatch_tool("move_file", {"source": src, "destination": target}, approved_tool="move_file")
            self.assertEqual(result["status"], "error")
            self.assertTrue((self.root / src).exists())
        self.assertEqual((self.root / "existente.md").read_text(encoding="utf-8"), "original")
        result = self.agent.dispatch_tool("move_file", {"source": src, "destination": "movido.md"}, approved_tool="move_file")
        self.assertEqual(result["status"], "ok")
        self.assertFalse((self.root / src).exists())
        self.assertEqual((self.root / "movido.md").read_text(encoding="utf-8"), self.text)

    def test_delete_moves_file_to_recoverable_trash(self):
        call = lambda subpath: self.agent.dispatch_tool("delete_file", {"subpath": subpath}, approved_tool="delete_file")
        self.assertEqual(call("../outside.txt")["status"], "error")
        self.assertEqual(call("carpeta")["status"], "error")
        result = call("carpeta/nota.md")
        self.assertEqual(result["status"], "ok")
        self.assertFalse((self.root / "carpeta/nota.md").exists())
        trash = self.root / result["recoverable_at"]
        self.assertEqual(trash.read_text(encoding="utf-8"), self.text)
        self.assertEqual(self.agent.dispatch_tool("read_file", {"subpath": result["recoverable_at"]})["status"], "error")

    def test_terminal_runs_only_documented_tasks_with_valid_arguments(self):
        call = lambda **args: self.agent.dispatch_tool("execute_terminal", args, approved_tool="execute_terminal")
        self.assertEqual(call(task="comando libre")["status"], "error")
        self.assertEqual(call(task="python_version", command="otro")["status"], "error")
        self.assertEqual(call(task="python_version", subpath="carpeta/nota.md")["status"], "error")
        self.assertIn("Python ", call(task="python_version")["output"])
        self.assertEqual(call(task="validate_json", subpath="../fuera.json")["status"], "error")
        path = self.root / "datos.json"
        path.write_text('{"prueba":"Ñandutí"}', encoding="utf-8")
        self.assertEqual(call(task="validate_json", subpath="datos.json")["status"], "ok")
        path.write_text("{", encoding="utf-8")
        self.assertEqual(call(task="validate_json", subpath="datos.json")["status"], "error")
        path.write_text('{"prueba":NaN}', encoding="utf-8")
        self.assertEqual(call(task="validate_json", subpath="datos.json")["status"], "error")

    def test_missing_root_does_not_create_a_folder(self):
        missing = self.base / "missing"
        with self.assertRaises(FileNotFoundError):
            NodAgent(missing)
        self.assertFalse(missing.exists())
