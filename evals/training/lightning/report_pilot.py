"""Audit the paired synthetic decisions against the fixed local validation labels."""
import argparse
import json
from pathlib import Path

from train import EXPECTED, load, pilot_indices


def audit(data, folder):
    train, validation = load(data)
    meta = json.loads((folder / "run.json").read_text())
    indices = [pilot_indices(train, 4), pilot_indices(validation, 2)]
    if meta["mode"] != "pilot" or meta["hashes"] != EXPECTED or meta["selected"] != indices:
        raise ValueError("Los datos no corresponden al piloto")
    labels = [json.loads(validation[i][2]["content"])["accion"] for i in indices[1]]
    result = {}
    for filename in ["comparison.json", "markdown.json"]:
        rows = json.loads((folder / filename).read_text())
        if [r["id"] for r in rows] != indices[1] or [r["expected"] for r in rows] != labels:
            raise ValueError("Orden o etiquetas incorrectos")
        scores = {}
        for variant in ["base", "adapter"]:
            scores[variant] = {
                "correct": sum(r[variant] == r["expected"] for r in rows),
                "invalid": sum(r[variant] is None for r in rows),
                "early_reads": sum(r[variant] == "read_file" != r["expected"] for r in rows),
                "needed_reads": sum(r[variant] == "read_file" == r["expected"] for r in rows),
                "stops": sum(r[variant] == r["expected"] and r["expected"] in ("acotar", "abstener") for r in rows),
            }
        scores["fixed"] = [r["id"] for r in rows if r["base"] != r["expected"] == r["adapter"]]
        scores["lost"] = [r["id"] for r in rows if r["base"] == r["expected"] != r["adapter"]]
        result[filename] = scores
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("folder", type=Path)
    args = parser.parse_args()
    print(json.dumps(audit(args.data, args.folder), indent=2))
