import tempfile
import json
from collections import Counter
import unittest
from hashlib import sha256
from pathlib import Path
from unittest.mock import patch

import train


class GuardTests(unittest.TestCase):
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
