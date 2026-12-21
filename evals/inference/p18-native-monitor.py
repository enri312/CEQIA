"""Resource sampler for the actual avatar + Fish + model cooperation session."""
import argparse
import json
import os
import subprocess
import tempfile
import time
from pathlib import Path
import runpy

import psutil

ROOT = Path(__file__).resolve().parents[2]
helpers = runpy.run_path(str(Path(__file__).with_name("three-model-resources.py")))
engines_under = helpers["engines_under"]
terminate_owned = helpers["terminate_owned"]
primary_sleeping = helpers["primary_sleeping"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--seconds", type=int, default=1800)
    args = parser.parse_args()
    if any(p.info["name"] in {"ceqia.exe", "llama-server.exe"} for p in psutil.process_iter(["name"])):
        raise SystemExit("Cerrá la sesión de CEQIA o llama.cpp antes de la prueba aislada.")
    artifacts = ROOT / "runtime/artifacts"
    out = Path(tempfile.mkdtemp(prefix="p18-native-", dir=artifacts))
    print(out, flush=True)
    env = {**os.environ, "CEQIA_INFERENCE_HOME": os.environ.get("CEQIA_INFERENCE_HOME", "D:/CEQIA-model-evaluation")}
    monitor = subprocess.Popen(["nvidia-smi", "-i", "0", "--query-gpu=memory.used,memory.total,temperature.gpu",
                                "--format=csv,noheader,nounits", "-lms", "500"],
                               stdout=subprocess.PIPE, text=True, creationflags=subprocess.CREATE_NO_WINDOW)
    child = None
    started = time.monotonic()
    failure = None
    samples = []
    seen = {}
    try:
        with (out / "samples.jsonl").open("w", encoding="utf-8") as log:
            for line in monitor.stdout:
                gpu, total, temperature = map(float, line.strip().split(","))
                ram = psutil.virtual_memory().available // (1 << 20)
                if child is None:
                    if gpu >= 3500 or ram < 3072:
                        raise RuntimeError("Margen inicial insuficiente")
                    child = psutil.Popen(["node", str(ROOT / "scripts/testing/desktop/p18-native.mjs"),
                                           "--seconds", str(args.seconds), "--out", str(out)],
                                          cwd=ROOT, env=env)
                if child.poll() is not None:
                    break
                engines = engines_under(child)
                seen.update((e["pid"], e) for e in engines)
                try:
                    phase = (out / "phase.txt").read_text(encoding="utf-8").strip()
                except OSError:
                    phase = "setup"
                gpu_aux = any(e["role"] != "gemma" and e["gpu_layers"] > 0 for e in engines)
                sleeping = primary_sleeping(engines) if gpu_aux else None
                sample = {"seconds": round(time.monotonic()-started, 3), "phase": phase,
                          "vram_mib": int(gpu), "total_mib": int(total), "temperature_c": temperature,
                          "ram_available_mib": ram, "engines": engines, "primary_sleeping": sleeping}
                samples.append(sample)
                log.write(json.dumps(sample)+"\n")
                log.flush()
                if gpu >= 3900 or ram < 1024 or time.monotonic()-started > args.seconds+600:
                    raise RuntimeError("Límite de seguridad de la prueba")
        if child is None or child.poll() is None:
            raise RuntimeError("Terminó la telemetría antes de la sesión")
        if child.returncode:
            raise RuntimeError(f"Falló la sesión nativa ({child.returncode})")
        result = json.loads((out/"native.json").read_text(encoding="utf-8"))
        assert result["elapsed"] >= args.seconds and all(t["ok"] for t in result["turns"])
        assert set(e["role"] for e in seen.values()) == {"gemma","lfm3","qwen"}, "Falta un especialista"
        assert max(sum(e["role"]!="gemma" for e in s["engines"]) for s in samples) <= 1
        gpu_review = [s for s in samples if any(e["role"]!="gemma" and e["gpu_layers"]>0 for e in s["engines"])]
        if gpu_review:
            assert any(s["primary_sleeping"] is True for s in gpu_review)
            assert not any(s["primary_sleeping"] is False for s in gpu_review)
        active = [s for s in samples if s["phase"] not in {"setup","cleanup"}] or samples
        assert max(s["vram_mib"] for s in active) <= 3500, "VRAM sobre presupuesto"
        assert min(s["ram_available_mib"] for s in active) >= 3072, "RAM bajo presupuesto"
    except Exception as error:
        failure = f"{type(error).__name__}: {error}"
        if child is not None and child.poll() is None:
            terminate_owned(child)
    finally:
        monitor.terminate()
        monitor.wait()
        result = {"samples": len(samples), "processes": list(seen.values()), "failure": failure}
        if samples:
            result.update(vram_peak_mib=max(s["vram_mib"] for s in samples),
                          ram_min_mib=min(s["ram_available_mib"] for s in samples),
                          temperature_max_c=max(s["temperature_c"] for s in samples))
        (out/"resources.json").write_text(json.dumps(result,indent=2),encoding="utf-8")
        print(json.dumps(result,ensure_ascii=False),flush=True)
    if failure:
        raise SystemExit(failure)


if __name__ == "__main__":
    main()
