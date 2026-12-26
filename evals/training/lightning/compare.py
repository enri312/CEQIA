"""Compare decisions using the same validation prompts before and after LoRA."""
import argparse
import json
from pathlib import Path

from train import EXPECTED, MODEL, load, pilot_indices


def decision(text, allow_markdown=False):
    if allow_markdown and text.startswith("```json\n") and text.endswith("\n```"):
        text = text[8:-4].strip()
    try:
        obj = json.loads(text)
    except ValueError:
        return None
    if (isinstance(obj, dict) and set(obj) == {"accion", "motivo"}
            and isinstance(obj["motivo"], str) and obj["motivo"].strip()
            and isinstance(obj["accion"], str)):
        return obj["accion"]
    return None


def compare(folder, adapter, allow_markdown=False):
    report = json.loads((adapter/"run.json").read_text())
    validation = load(folder)[1]
    ids = pilot_indices(validation, 2)
    if report["mode"] != "pilot" or report["hashes"] != EXPECTED or report["selected"][1] != ids:
        raise ValueError("Piloto o validación incompatible")
    generate_pairs(validation, ids, adapter, report["revision"], allow_markdown)


def generate_pairs(validation, ids, adapter, rev, allow_markdown, record_strict=False):
    import torch
    from peft import PeftModel
    from transformers import AutoModelForMultimodalLM, AutoTokenizer

    tok = AutoTokenizer.from_pretrained(MODEL, revision=rev, local_files_only=True)
    model = AutoModelForMultimodalLM.from_pretrained(
        MODEL, revision=rev, dtype=torch.bfloat16, device_map={"":0}, local_files_only=True)
    rows = [{"id":i, "expected":json.loads(validation[i][2]["content"])["accion"]} for i in ids]
    with torch.inference_mode():
        for mode in ("base", "adapter"):
            if mode == "adapter":
                model = PeftModel.from_pretrained(model, adapter)
            model.eval()
            for row in rows:
                prompt = tok.apply_chat_template(validation[row["id"]][:2], tokenize=False,
                                                 add_generation_prompt=True)
                inputs = tok(prompt, add_special_tokens=False, return_tensors="pt").to("cuda")
                result = model.generate(**inputs, max_new_tokens=96, do_sample=False)
                raw = tok.decode(result[0,inputs.input_ids.shape[1]:],skip_special_tokens=True)
                row[mode] = decision(raw.strip(), allow_markdown)
                if record_strict:
                    row[mode + "_strict"] = decision(raw.strip())
            print(mode, "aciertos", sum(r[mode]==r["expected"] for r in rows),
                  "formato inválido",sum(r[mode] is None for r in rows),
                  "lecturas fuera de turno",sum(r[mode]=="read_file" and r["expected"]!="read_file" for r in rows),
                  "lecturas correctas",sum(r[mode]==r["expected"]=="read_file" for r in rows),flush=True)
    filename = "markdown.json" if allow_markdown else "comparison.json"
    (adapter/filename).write_text(json.dumps(rows,indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("adapter", type=Path)
    parser.add_argument("--allow-markdown",action="store_true",
                        help="Admitir también un único bloque JSON Markdown sin prosa")
    args = parser.parse_args()
    compare(args.data, args.adapter, args.allow_markdown)
