import tempfile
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
