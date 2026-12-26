"""Package only the verified synthetic splits and the Studio files."""
import argparse
import tempfile
import zipfile
from pathlib import Path

from train import EXPECTED, load

parser = argparse.ArgumentParser()
parser.add_argument("data", type=Path)
args = parser.parse_args()
load(args.data)
folder = Path(__file__).parent
output = Path(tempfile.mkdtemp(prefix="studio-", dir=args.data.parent)) / "CEQIA-LoRA-piloto-01.zip"
with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED) as archive:
    for name in ("train.py", "README.md", "requirements.txt", "piloto.ipynb"):
        archive.write(folder / name, name)
    for name in EXPECTED:
        archive.write(args.data / name, "data/" + name)
with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
    with zipfile.ZipFile(output) as archive:
        archive.extractall(tmp)
    load(Path(tmp) / "data")
print(output)
