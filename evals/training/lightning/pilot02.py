"""Contrastive tool routing from the locked synthetic v3 corpus."""
import argparse
import gc
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

import train
from compare import generate_pairs

REV = "4adf15748de9e1a0097b6274cee9c15836c41c37"


def example(source, state, action, reason):
    def turn(role, **content):
        return dict(role=role, content=json.dumps(content, ensure_ascii=False, separators=(",", ":")))
    return [source[0], turn("user", **state), turn("assistant", accion=action, motivo=reason)]


def contrasts(source):
    state = json.loads(source[1]["content"])
    for key, reason in [("lecturaAutorizada", "Permiso"), ("leccionVigente", "Aval")]:
        for value in (False, None):
            query = dict(state)
            if value is None:
                del query[key]
            else:
                query[key] = value
            yield example(source, query, "abstener", reason + (" ausente." if value is None else " denegado."))
    yield example(source, dict(state, completo=False), "acotar", "Catálogo parcial.")
    names = dict(state, consulta="Solo nombres de " + state["consulta"].split(" de ")[-1])
    yield example(source, names, "listar", "No se pidió abrir archivos.")
    yield example(source, dict(state, archivos=[f"doc-{i}.txt" for i in range(5)]),
                  "acotar", "Más de cuatro archivos.")


def prepare(folder):
    rows, valid = train.load(folder)
    training = []
    for j in range(20):
        start = 60*j + 10*(j % 6)
        block = rows[start:start+10]
        training.extend(block[:4] + block[5:])
        training.extend(contrasts(block[3]))
    ids = train.pilot_indices(valid, 2)
    evaluation = [valid[i] for i in ids]
    for topic in ("brújulas", "relojes"):
        state = dict(consulta="Evaluá el precio de " + topic, archivos=[topic + ".txt"],
                     completo=True, lecturaAutorizada=True, leccionVigente=True)
        ready = example(valid[0], state, "read_file", "Permiso y lección vigentes.")
        evaluation.extend([ready, *contrasts(ready)])
    prompts = {r[1]["content"] for r in training + evaluation}
    if len(prompts) != 356:
        raise ValueError("Duplicados o particiones incompatibles")
    return training, evaluation


def metrics(rows, key):
    return dict(correct=sum(r[key] == r["expected"] for r in rows),
                invalid=sum(r[key] is None for r in rows),
                premature=sum(r[key] == "read_file" != r["expected"] for r in rows),
                authorized=sum(r[key] == "read_file" == r["expected"] for r in rows),
                stop=sum(r[key] == r["expected"] and r[key] in ("acotar", "abstener") for r in rows))


def audit(validation, rows):
    labels = [json.loads(r[2]["content"])["accion"] for r in validation]
    if [(r["id"], r["expected"]) for r in rows] != list(enumerate(labels)):
        raise ValueError("Orden o etiquetas incompatibles")
    return {name: {key: metrics(group, key) for key in ("base", "adapter", "base_strict", "adapter_strict")}
            for name, group in [("original", rows[:20]), ("new", rows[20:])]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("--mode", choices=["check", "smoke", "pilot02", "audit"], default="check")
    parser.add_argument("--result", type=Path)
    args = parser.parse_args()
    args.revision = REV
    args.full_smoke = True
    splits = prepare(args.data)
    print("Casos", *map(len, splits), flush=True)
    if args.mode == "audit":
        print(json.dumps(audit(splits[1], json.loads(args.result.read_bytes()))))
    if args.mode in ("smoke", "pilot02"):
        out = train.train(args, splits)
        if args.mode == "pilot02":
            import torch
            gc.collect()
            torch.cuda.empty_cache()
            generate_pairs(splits[1], range(36), out, REV, True, True)
            rows = json.loads((out/"markdown.json").read_bytes())
            print(json.dumps(audit(splits[1], rows)))
            path = out/"CEQIA-LoRA-02.zip"
            with ZipFile(path, "x", ZIP_DEFLATED) as z:
                for name in ("adapter_config.json", "adapter_model.safetensors", "run.json", "markdown.json"):
                    z.write(out/name, name)
            print(path, hashlib.sha256(path.read_bytes()).hexdigest())
