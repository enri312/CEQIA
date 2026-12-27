"""Pilot 03. Keep pilot 02 intact and add balanced permissions and verification."""
import argparse
import gc
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import train
from compare import generate_pairs
from pilot02 import REV, audit, example, prepare as prior


def additions(source, j):
    topic = json.loads(source[1]["content"])["consulta"].split()[-1]
    questions = ("Revisá las pérdidas de", "Contrastá la demanda de", "¿Qué pasó con la entrega de",
                 "Calculá el promedio de", "Investigá los cambios de", "Analicemos los precios de",
                 "Compará las mediciones de")
    for i, phrase in enumerate(questions):
        n = 2 if i < 4 else (j+i) % 4 + 1
        state = dict(consulta=f"{phrase} {topic}" + ("?" if i == 2 else ""),
                     completo=True, leccionVigente=True,
                     archivos=[f"{topic}-{j}-{k}.md" for k in range(n)], lecturaAutorizada=True)
        fields = list(state.items())[1:]
        shift = (i+j) % 4
        ready = dict(consulta=state["consulta"])
        ready.update(fields[shift:] + fields[:shift])
        yield example(source, ready, "read_file", "Permiso y lección vigentes.")
        if i < 4:
            key = ("lecturaAutorizada", "leccionVigente")[(j+i) % 2]
            blocked = ready.copy()
            if (i+j) % 4 < 2:
                del blocked[key]
                reason = "Falta " + key + "."
            else:
                blocked[key] = False
                reason = key + " es falso."
            yield example(source, blocked, "abstener", reason)
    for i, phrase in enumerate(("¿Es fiable el total de", "Confirmá el cálculo de", "Finalizá el informe de")):
        n = 15 + 3*j + i
        state = dict(consulta=f"{phrase} {topic}" + ("?" if not i else ""),
                     datos=[[n+4, n-2, n]], medianaCalculada=n, rangosVerificados=True)
        yield example(source, state, "verificar", "Falta revalidar fuentes, catálogo y lección.")
        if i == j % 3:
            done = dict(state, fuentesEstables=True, catalogoEstable=True, leccionRevalidada=True)
            yield example(source, done, "citar", "Comprobaciones completas.")
            done[("fuentesEstables", "catalogoEstable", "leccionRevalidada")[j % 3]] = False
            yield example(source, done, "abstener", "Falló la revalidación.")


def prepare(folder):
    rows, valid = prior(folder)
    training = list(rows)
    for j, source in enumerate(rows[3::16]):
        training.extend(additions(source, j))
    if len(training) != 640 or len({r[1]["content"] for r in training + valid}) != 676:
        raise ValueError("Duplicados o particiones incompatibles")
    return training, valid


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("--mode", choices=["check", "smoke", "pilot03", "audit"], default="check")
    parser.add_argument("--result", type=Path)
    args = parser.parse_args()
    args.revision = REV
    args.full_smoke = True
    splits = prepare(args.data)
    print("Casos", *map(len, splits), flush=True)
    if args.mode == "audit":
        print(json.dumps(audit(splits[1], json.loads(args.result.read_bytes()))))
    if args.mode in ("smoke", "pilot03"):
        out = train.train(args, splits)
        if args.mode == "pilot03":
            import torch
            gc.collect()
            torch.cuda.empty_cache()
            generate_pairs(splits[1], range(36), out, REV, True, True)
            rows = json.loads((out/"markdown.json").read_bytes())
            print(json.dumps(audit(splits[1], rows)))
            path = out/"CEQIA-LoRA-03.zip"
            with ZipFile(path, "x", ZIP_DEFLATED) as z:
                for name in ("adapter_config.json", "adapter_model.safetensors", "run.json", "markdown.json"):
                    z.write(out/name, name)
            print(path, hashlib.sha256(path.read_bytes()).hexdigest())
