"""Closed-input LoRA run. No cloud actions or model downloads by default."""
import argparse
import hashlib
import json
import math
import random
import time
from collections import defaultdict
import tempfile
from pathlib import Path

MODEL = "google/gemma-4-E2B-it"
EXPECTED = {
    "train.jsonl": "d256c296ee4922c7b5498f77576f78aac5828f3b9ae828af26c5fa105bbb8afb",
    "validation.jsonl": "d8aeeafa387614df6f6c27cd1356c9b8fa9dda92dba55676eb3426ee0975a79e",
}


def load(folder):
    if {p.name for p in folder.iterdir()} != set(EXPECTED):
        raise ValueError("Solo se permiten las dos particiones sintéticas")
    batches = []
    for name, digest in EXPECTED.items():
        path = folder / name
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 4_000_000:
            raise ValueError(name)
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Lote alterado: " + name)
        batches.append([json.loads(line)["messages"] for line in data.splitlines()])
    return batches


def encode(messages, tokenizer):
    if tokenizer is None:
        prefix = list(messages[1]["content"].encode())
        full = prefix + list(messages[2]["content"].encode()) + [1]
    else:
        def render(turns, generate):
            text = tokenizer.apply_chat_template(turns, tokenize=False, add_generation_prompt=generate)
            return tokenizer.encode(text, add_special_tokens=False)
        prefix = render(messages[:2], True)
        full = render(messages, False)
    if not prefix or full[:len(prefix)] != prefix or not len(prefix) < len(full) <= 1024:
        raise ValueError("Plantilla incompatible o secuencia fuera del límite")
    return full, [-100]*len(prefix) + full[len(prefix):]


def pilot_indices(rows, count):
    """Choose different topics for every example of an action."""
    rng = random.Random(42)
    groups = defaultdict(lambda: defaultdict(list))
    for index, (_, query, answer) in enumerate(rows):
        topic = json.loads(query["content"])["consulta"].split()[-1]
        groups[json.loads(answer["content"])["accion"]][topic].append(index)
    if len(groups) != 10 or any(len(topics) < count for topics in groups.values()):
        raise ValueError("Cobertura insuficiente")
    picked = {action:[rng.choice(topics[k]) for k in rng.sample(sorted(topics),count)]
              for action,topics in groups.items()}
    if "read_file" in groups and "abstener" in groups:
        # Match each missing or denied permission to the exact allowed state.
        def state(i):
            return json.loads(rows[i][1]["content"])
        allowed = {s["consulta"]:i for bucket in groups["read_file"].values()
                   for i in bucket if (s:=state(i)).get("lecturaAutorizada") is True}
        pairs = []
        used = set()
        for topics in sorted(groups["abstener"]):
            for i in groups["abstener"][topics]:
                s = state(i)
                if topics in used or not s.get("archivos") or s.get("leccionVigente") is not True:
                    continue
                if s.get("lecturaAutorizada") is True or s["consulta"] not in allowed:
                    continue
                yes = allowed[s["consulta"]]
                if state(yes) != dict(s,lecturaAutorizada=True):
                    continue
                if ("lecturaAutorizada" in s) != (len(pairs)%2 == 0):
                    continue
                pairs.append((yes,i))
                used.add(topics)
                if len(pairs)==count:
                    break
            if len(pairs)==count:
                break
        if len(pairs)!=count:
            raise ValueError("Faltan pares de permisos")
        picked["read_file"],picked["abstener"] = zip(*pairs)
    return [i for bucket in picked.values() for i in bucket]


def inspect_access(api, metadata, tokenizer_for, splits, revision=None):
    """Check every shard by HEAD without requesting the full model or CUDA."""
    info = api.model_info(MODEL, revision=revision, timeout=30)
    sha = info.sha
    if not sha or len(sha)!=40 or (revision and sha!=revision):
        raise ValueError("Revisión inesperada")
    shards = [s.rfilename for s in info.siblings if s.rfilename.endswith(".safetensors")
              and "/" not in s.rfilename]
    if not shards:
        raise ValueError("No hay pesos safetensors")
    sizes = [metadata(MODEL, name, sha).size for name in shards]
    if not all(size and size > 0 for size in sizes):
        raise ValueError("Tamaño de pesos sin verificar")
    tokenizer = tokenizer_for(MODEL, revision=sha)
    longest = max(len(encode(row,tokenizer)[0]) for split in splits for row in split)
    return dict(revision=sha, shards=len(shards), bytes=sum(sizes), longest=longest)


def access(args, splits):
    from huggingface_hub import HfApi, get_hf_file_metadata, hf_hub_url
    from transformers import AutoTokenizer

    def metadata(repo, filename, sha):
        return get_hf_file_metadata(hf_hub_url(repo,filename,revision=sha),timeout=30)

    report = inspect_access(HfApi(),metadata,AutoTokenizer.from_pretrained,splits,args.revision)
    print(json.dumps(report))


def train(args, splits):
    import torch
    from transformers import Gemma4TextConfig, Gemma4Config, AutoModelForMultimodalLM
    from peft import LoraConfig, PeftModel, get_peft_model
    start = time.monotonic()
    torch.manual_seed(42)
    rng = random.Random(42)
    smoke = args.mode == "smoke"
    revision = "random-tiny"
    tokenizer = None
    if smoke:
        torch.set_num_threads(2)
        config = Gemma4TextConfig(vocab_size=256, vocab_size_per_layer_input=256,
            hidden_size=32, hidden_size_per_layer_input=8, intermediate_size=64,
            num_hidden_layers=2, num_attention_heads=2, num_key_value_heads=1,
            head_dim=16, global_head_dim=16, layer_types=["sliding_attention","full_attention"],
            max_position_embeddings=1024)
        base = AutoModelForMultimodalLM.from_config(Gemma4Config(
            text_config=config, vision_config=None, audio_config=None))
    else:
        if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
            raise RuntimeError("Se requiere una GPU CUDA compatible con BF16")
        from huggingface_hub import model_info
        from transformers import AutoTokenizer
        revision = model_info(MODEL, revision=args.revision).sha
        if not revision:
            raise RuntimeError("Falta la revisión del modelo")
        tokenizer = AutoTokenizer.from_pretrained(MODEL, revision=revision)
        base = AutoModelForMultimodalLM.from_pretrained(
            MODEL, revision=revision, dtype=torch.bfloat16, device_map={"":0})
    target = r".*language_model\.layers\.\d+\.self_attn\.(q_proj|v_proj)"
    base.config.use_cache = False
    base.activation_checkpointing_enable(activation_checkpointing_kwargs={"use_reentrant":False})
    adapter = LoraConfig(r=8, lora_alpha=16, lora_dropout=0.05,
                         target_modules=target, bias="none", task_type="CAUSAL_LM")
    model = get_peft_model(base, adapter)
    active = {k:p for k,p in model.named_parameters() if p.requires_grad}
    if not active or any("lora_" not in k for k in active):
        raise RuntimeError("Parámetros inesperados")
    batches = [[encode(row, tokenizer) for row in split] for split in splits]
    selected = None
    if args.mode == "pilot" or (smoke and not getattr(args, "full_smoke", False)):
        selected = [pilot_indices(rows,n) for rows,n in zip(splits,(4,2),strict=True)]
        batches = [[rows[i] for i in ids] for rows, ids in zip(batches,selected,strict=True)]
    if args.mode == "preflight":
        print("Plantilla y modelo listos",len(active),"revision",revision)
        print("Longitud máxima",max(len(x) for batch in batches for x,_ in batch))
        return
    optim = torch.optim.AdamW(active.values(), lr=1e-4)
    output = Path(tempfile.mkdtemp(prefix="adapter-",dir=args.data.parent))
    print(output)
    before = [p.detach().clone() for p in active.values()]
    def loss(pair):
        ids, labels = pair
        return model(input_ids=torch.tensor([ids],device=model.device),
                     labels=torch.tensor([labels],device=model.device),use_cache=False).loss
    training, validation = batches
    @torch.no_grad()
    def measure():
        model.eval()
        mean = sum(loss(pair).item() for pair in validation)/len(validation)
        if not math.isfinite(mean):
            raise ValueError("Validación no finita")
        return mean
    prior = measure()
    rng.shuffle(training)
    model.train()
    for offset in range(0,len(training),8):
        group = training[offset:offset+8]
        optim.zero_grad(set_to_none=True)
        for pair in group:
            (loss(pair)/len(group)).backward()
        torch.nn.utils.clip_grad_norm_(list(active.values()),1,error_if_nonfinite=True)
        optim.step()
    if not any(not torch.equal(v,p) for v,p in zip(before,active.values())):
        raise RuntimeError("Ningún parámetro LoRA cambió")
    val = measure()
    model.save_pretrained(output, safe_serialization=True, save_embedding_layers=False)
    count = sum(p.numel() for p in active.values())
    del optim, active, before
    model = PeftModel.from_pretrained(model.unload(),output).eval()
    restored = measure()
    if not math.isclose(val,restored,rel_tol=1e-4,abs_tol=1e-5):
        raise ValueError("No coincide la pérdida al recargar el adaptador")
    result = dict(mode=args.mode, revision=revision, hashes=EXPECTED,
                  training=len(training), validation=len(validation),
                  loss=val, trainable=count, before=prior, reloaded=restored,
                  elapsed_seconds=round(time.monotonic()-start,2), selected=selected,
                  peak_allocated_mib=None if smoke else torch.cuda.max_memory_allocated()/2**20,
                  torch_version=torch.__version__, seed=42, steps=math.ceil(len(training)/8))
    (output/"run.json").write_text(json.dumps(result,indent=2),encoding="utf8")
    print(result)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("data",type=Path)
    parser.add_argument("--mode",choices=["check","smoke","access","preflight","pilot","train"],default="check")
    parser.add_argument("--revision",help="SHA validado por preflight")
    args = parser.parse_args()
    if args.mode in ("pilot", "train") and not args.revision:
        parser.error("Falta --revision con el SHA comprobado en preflight")
    if args.revision and (len(args.revision)!=40 or set(args.revision)-set("0123456789abcdef")):
        parser.error("Se requiere el SHA completo")
    splits = load(args.data)
    print("Verificado", *map(len,splits))
    if args.mode == "access":
        access(args,splits)
    elif args.mode != "check":
        train(args,splits)
