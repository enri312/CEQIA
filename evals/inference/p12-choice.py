"""Gemma 4 E2B Windows text evaluation. Synthetic inputs only, one engine at a time."""
import json
import math
import os
import socket
import statistics
import subprocess
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

home = Path(os.environ.get("CEQIA_INFERENCE_HOME", "runtime/inference"))
server = home / "runtimes/llama-b13368/bin/llama-server.exe"
fixture = json.loads(Path("evals/fixtures/p12-choice.json").read_text(encoding="utf8"))
samples = sum(fixture["sets"], [])
assert len({tuple(sorted(x)) for x in samples}) == 20
assert all(sum(x) % 3 == 0 for x in samples)
Path("runtime/artifacts").mkdir(exist_ok=True, parents=True)
out = Path(tempfile.mkdtemp(prefix="p12-choice-", dir="runtime/artifacts"))
print(out, flush=True)
client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
fields = ["media", "sumaCuadrados", "divisor", "varianza"]
options = ["media", "mediana", "varianza", "aclarar"]


def monitor(proc, usage):
    for line in proc.stdout:
        if line.strip().isdigit():
            usage.append(int(line))


def evaluate(name, model):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    rows, gpu = [], []
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    meter = subprocess.Popen(["nvidia-smi", "-i", "0", "--query-gpu=memory.used",
                              "--format=csv,noheader,nounits", "-lms", "300"],
                             stdout=subprocess.PIPE, text=True, creationflags=flags)
    threading.Thread(target=monitor, args=(meter, gpu), daemon=True).start()
    engine = None
    try:
        time.sleep(1)
        if not gpu or gpu[-1] > 1050:
            raise RuntimeError(f"Revisar VRAM inicial: {gpu[-1:]}")
        start = time.monotonic()
        with (out / (name+".log")).open("wb") as log:
            engine = subprocess.Popen([server, "-m", home / "models" / model, "--host",
                                       "127.0.0.1", "--port", str(port), "-ngl", "12",
                                       "-c", "4096", "-np", "1", "-t", "6", "--no-mmproj",
                                       "--reasoning", "off", "--jinja", "--no-agent"],
                                      creationflags=flags, stdout=log, stderr=log)
        for _ in range(240):
            if engine.poll() is not None:
                raise RuntimeError(name+" no arrancó")
            try:
                with client.open(url+"/health", timeout=2) as res:
                    if res.status == 200:
                        break
            except OSError:
                time.sleep(.5)
        else:
            raise TimeoutError("inicio")
        load = time.monotonic() - start

        def ask(group, prompt, question, expected, schema):
            if engine.poll() is not None or max(gpu) >= 3900:
                raise RuntimeError("Motor detenido o margen de VRAM insuficiente")
            body = dict(model="gemma", temperature=0, seed=123, max_tokens=192,
                        messages=[dict(role="system", content=prompt), dict(role="user", content=question)],
                        response_format=dict(type="json_schema", json_schema=dict(name="test", strict=True,
                            schema=dict(type="object", properties=schema, required=list(schema), additionalProperties=False))))
            req = urllib.request.Request(url+"/v1/chat/completions", json.dumps(body).encode(),
                                         {"Content-Type": "application/json"})
            t = time.monotonic()
            with client.open(req, timeout=90) as res:
                result = json.load(res)["choices"][0]
            seconds = time.monotonic() - t
            try:
                answer = json.loads(result["message"]["content"])
            except (ValueError, TypeError):
                answer = None
            ok = result["finish_reason"] == "stop" and answer == expected and all(
                type(answer[k]) is type(v) for k, v in expected.items())
            rows.append(dict(group=group, question=question, answer=answer, expected=expected, ok=ok, seconds=seconds))
            report = dict(name=name, load=load, initial=gpu[0], peak=max(gpu), rows=rows)
            (out / (name+".json")).write_text(json.dumps(report, indent=2), encoding="utf8")
            print(name, len(rows), ok, round(seconds, 2), max(gpu), flush=True)

        for question, expected in fixture["tasks"]:
            ask("elección", "Elegí el procedimiento para el pedido. Usá aclarar si faltan datos para elegir o no está disponible.",
                question, dict(op=expected), dict(op=dict(type="string", enum=options)))
        for i, xs in enumerate(samples):
            m = sum(xs)//3
            ss = sum((x-m)**2 for x in xs)
            ask("AB"[i//10], "Resuelve el ejercicio y responde solo con los cuatro campos JSON requeridos.",
                f"¿Cuál es la varianza muestral de {xs}?", dict(zip(fields, [m, ss, 2, ss//2])),
                {k: dict(type="integer") for k in fields})
        for group in ["elección", "A", "B"]:
            part = [r for r in rows if r["group"] == group]
            times = sorted(r["seconds"] for r in part)
            print(name, group, sum(r["ok"] for r in part), statistics.median(times), times[math.ceil(.95*len(times))-1])
    finally:
        for proc in (engine, meter):
            if proc and proc.poll() is None:
                proc.kill()
                proc.wait()


evaluate("E2B", "gemma4-e2b/gemma-4-E2B-it-Q4_K_M.gguf")
