import tempfile
import json
from collections import Counter
import unittest
from hashlib import sha256
from pathlib import Path
from unittest.mock import patch

import train
import pilot02
import pilot03
import report_pilot
from compare import decision


class GuardTests(unittest.TestCase):
    def test_pilot03(self):
        src = pilot02.example([{}], dict(consulta="Observá los mapas"), "read_file", "ok")
        for j in range(20):
            extra = list(pilot03.additions(src, j))
            states = [json.loads(r[1]["content"]) for r in extra]
            labels = [json.loads(r[2]["content"])["accion"] for r in extra]
            self.assertEqual(Counter(labels), dict(read_file=7, abstener=5, verificar=3, citar=1))
            for i in range(0, 8, 2):
                self.assertEqual(labels[i:i+2], ["read_file", "abstener"])
                self.assertEqual(sum(states[i+1].get(k) != v for k, v in states[i].items()), 1)
            for state, label in zip(states, labels):
                if "archivos" in state:
                    ok = state.get("lecturaAutorizada") and state.get("leccionVigente")
                    self.assertEqual(bool(ok), label == "read_file")
                else:
                    self.assertEqual(sorted(state["datos"][0])[1], state["medianaCalculada"])
                    self.assertEqual(label == "verificar", "fuentesEstables" not in state)

    def test_contrasts(self):
        state = dict(consulta="Revisá el precio de piezas", archivos=["p.txt"],
                     completo=True, lecturaAutorizada=True, leccionVigente=True)
        source = pilot02.example([{}], state, "read_file", "ok")
        rows = list(pilot02.contrasts(source))
        self.assertEqual([json.loads(r[2]["content"])["accion"] for r in rows],
                         ["abstener"] * 4 + ["acotar", "listar", "acotar"])
        for row in rows:
            query = json.loads(row[1]["content"])
            self.assertEqual(sum(state[k] != query.get(k) for k in state), 1)
        self.assertRaises(ValueError, pilot02.audit, rows, [])
        self.assertEqual(pilot02.metrics([dict(expected="abstener", base="read_file")],
                                         "base")["premature"], 1)

    def test_paired_report(self):
        labels = ["mediana", "abstener"]
        data = [[{}, {}, {"content": json.dumps({"accion": a})}] for a in labels]
        rows = [dict(id=0, expected=labels[0], base=None, adapter="mediana"),
                dict(id=1, expected=labels[1], base="abstener", adapter="read_file")]
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(report_pilot, "load", return_value=([], data)), \
                patch.object(report_pilot, "pilot_indices", return_value=[0, 1]):
            folder = Path(tmp)
            meta = dict(mode="pilot", hashes=train.EXPECTED, selected=[[0, 1], [0, 1]])
            (folder / "run.json").write_text(json.dumps(meta))
            for name in ("comparison.json", "markdown.json"):
                (folder / name).write_text(json.dumps(rows))
            scores = report_pilot.audit(None, folder)["markdown.json"]
            self.assertEqual((scores["fixed"], scores["lost"]), ([0], [1]))
            self.assertEqual(scores["adapter"]["early_reads"], 1)
            self.assertEqual(scores["base"]["stops"], 1)
            (folder / "markdown.json").write_text(json.dumps(rows[::-1]))
            self.assertRaises(ValueError, report_pilot.audit, None, folder)

    def test_decision(self):
        self.assertEqual(decision('{"accion":"listar","motivo":"Solo nombres"}'),"listar")
        for raw in ("", "[]", "null", '{"accion":"leer"}',
                    '{"accion":"leer","motivo":""}', '{"accion":0,"motivo":"a"}'):
            self.assertIsNone(decision(raw))

    def test_markdown(self):
        raw = '{"accion":"listar","motivo":"Solo nombres"}'
        block = "```json\n" + raw + "\n```"
        self.assertIsNone(decision(block))
        self.assertEqual(decision(raw,True),"listar")
        self.assertEqual(decision(block,True),"listar")
        for bad in ("prosa"+block,block+"prosa",block+block,block[:-1],
                    block.replace("json","python"),block.replace(raw,"{}")):
            self.assertIsNone(decision(bad,True))

    def test_closed(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            data = b'{"messages":[]}\n'
            hashes = dict.fromkeys(train.EXPECTED,sha256(data).hexdigest())
            for name in hashes:
                (root/name).write_bytes(data)
            with patch.object(train,"EXPECTED",hashes):
                self.assertEqual(train.load(root),[[[]],[[]]])
                extra = root/"test.jsonl"
                extra.write_bytes(data)
                with self.assertRaises(ValueError):
                    train.load(root)
                extra.unlink()
                (root/"train.jsonl").write_bytes(data+b" ")
                with self.assertRaises(ValueError):
                    train.load(root)

    def test_selection(self):
        rows = [[{}, {"content":json.dumps({"consulta":"tema "+str(i)})},
                 {"content":json.dumps({"accion":a})}] for a in range(10) for i in range(8)]
        ids = train.pilot_indices(rows,4)
        self.assertEqual(ids,train.pilot_indices(rows,4))
        self.assertEqual(len(set(ids)),40)
        self.assertEqual(Counter(i//8 for i in ids),dict.fromkeys(range(10),4))
        self.assertRaises(ValueError,train.pilot_indices,rows,9)
        self.assertRaises(ValueError,train.pilot_indices,rows[8:],2)

    def test_permissions(self):
        rows = []
        for i in range(4):
            ok = dict(consulta="dato "+str(i),archivos=["a"],leccionVigente=True,lecturaAutorizada=True)
            denied = ok.copy()
            if i%2:
                del denied["lecturaAutorizada"]
            else:
                denied["lecturaAutorizada"] = False
            for action in ["read_file","abstener",*map(str,range(8))]:
                state = denied if action=="abstener" else ok
                rows.append([{},{"content":json.dumps(state)},{"content":json.dumps({"accion":action})}])
        indices = train.pilot_indices(rows,4)
        self.assertEqual(indices[:4],[0,10,20,30])
        self.assertEqual(indices[4:8],[1,11,21,31])
        rows[1][1]["content"] = rows[0][1]["content"]
        self.assertRaises(ValueError,train.pilot_indices,rows,4)

    def test_access(self):
        from types import SimpleNamespace as NS
        from unittest.mock import Mock
        sha = "a"*40
        info = NS(sha=sha,siblings=[NS(rfilename=f) for f in
                  ("model-1.safetensors","model-2.safetensors","config.json")])
        api = Mock()
        api.model_info.return_value=info
        tok = Mock()
        tok.apply_chat_template.side_effect=["a","ab"]
        tok.encode.side_effect=lambda text,**kw:list(text.encode())
        meta = Mock(return_value=NS(size=30))
        factory = Mock(return_value=tok)
        result=train.inspect_access(api,meta,factory,[[[{}, {}, {}]]])
        self.assertEqual(result,dict(revision=sha,shards=2,bytes=60,longest=2))
        self.assertEqual(meta.call_count,2)
        factory.assert_called_once_with(train.MODEL,revision=sha)
        self.assertRaises(ValueError,train.inspect_access,api,meta,factory,[],"b"*40)
        meta.side_effect=PermissionError
        self.assertRaises(PermissionError,train.inspect_access,api,meta,factory,[])
        info.siblings=[]
        self.assertRaises(ValueError,train.inspect_access,api,meta,factory,[])

    def test_prefix(self):
        class Fake:
            def apply_chat_template(self, turns, **kwargs):
                return "AB" if len(turns)==2 else "ABC"

            def encode(self, text, **kwargs):
                return list(text.encode())
        self.assertEqual(train.encode([{}, {}, {}],Fake()), ([65,66,67],[-100,-100,67]))
        with self.assertRaises(ValueError):
            train.encode([{},{"content":"q"},{"content":"x"*1024}],None)


if __name__ == "__main__":
    unittest.main()
