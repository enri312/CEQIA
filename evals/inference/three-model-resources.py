"""Run the compiled Rust integration test on Windows and record resource peaks.

Requires psutil and nvidia-smi. Reports only synthetic test process roles and
resource measurements, never the model server authentication keys or memories.
"""
import argparse
import json
import os
import subprocess
import tempfile
import time
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parents[2]


def engines_under(process):
    engines = []
    try:
        children = process.children(recursive=True)
    except psutil.NoSuchProcess:
        return engines
    for child in children:
        try:
            if child.name().lower() != "llama-server.exe":
                continue
            args = child.cmdline()
            path = Path(args[args.index("-m") + 1]).name.lower()
            role = ("gemma" if "gemma-4-e2b" in path else
                    "lfm3" if "lfm3-1.7b" in path else
                    "qwen" if "qwen3.5-4b" in path else "unknown")
            layers = int(args[args.index("-ngl") + 1])
            engines.append({"pid": child.pid, "role": role, "gpu_layers": layers})
        except (psutil.NoSuchProcess, psutil.AccessDenied, IndexError, ValueError):
            continue
    return engines


def terminate_owned(process):
    try:
        children = process.children(recursive=True)
        for child in children:
            try:
                child.kill()
            except psutil.NoSuchProcess:
                pass
        process.kill()
        psutil.wait_procs(children, timeout=5)
    except psutil.NoSuchProcess:
        pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--test-exe", type=Path, required=True)
    parser.add_argument("--cwd", type=Path, default=ROOT)
    args = parser.parse_args()
    if any(p.info["name"] == "llama-server.exe" for p in psutil.process_iter(["name"])):
        raise SystemExit("Ya hay un servidor llama.cpp en uso.")
    artifacts = ROOT / "runtime/artifacts"
    artifacts.mkdir(parents=True, exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix="three-model-resources-", dir=artifacts))
    print(out, flush=True)
    env = {**os.environ, "CEQIA_DATA_DIR": str(out / "data")}
    flags = subprocess.CREATE_NO_WINDOW
    monitor = subprocess.Popen(["nvidia-smi", "-i", "0", "--query-gpu=memory.used,memory.total",
                                "--format=csv,noheader,nounits", "-lms", "200"],
                               stdout=subprocess.PIPE, text=True, creationflags=flags)
    samples = []
    seen = {}
    failure = None
    test = None
    started = time.monotonic()
    try:
        for line in monitor.stdout:
            used, total = map(int, line.strip().split(","))
            ram = psutil.virtual_memory().available // (1 << 20)
            if test is None:
                if used >= 3500 or ram < 3072:
                    raise RuntimeError("Margen inicial insuficiente")
                test = psutil.Popen([str(args.test_exe.resolve()),
                    "local_inference::tests::live_three_model_budget", "--ignored", "--exact", "--nocapture"],
                    env=env, cwd=args.cwd)
            if test.poll() is not None:
                break
            engines = engines_under(test)
            seen.update((engine["pid"], engine) for engine in engines)
            samples.append({"seconds": round(time.monotonic() - started, 3), "vram_mib": used,
                            "vram_total_mib": total, "ram_available_mib": ram, "engines": engines})
            if used >= 3900 or ram < 1024 or time.monotonic() - started > 260:
                raise RuntimeError("Límite de seguridad de la prueba")
        if test is None or test.poll() is None:
            raise RuntimeError("Finalizó el monitor antes de la prueba")
        if test.returncode:
            raise RuntimeError(f"Prueba Rust falló ({test.returncode})")
        assert {e["role"] for e in seen.values()} == {"gemma", "lfm3", "qwen"}
        assert max(sum(e["role"] in {"lfm3", "qwen"} for e in s["engines"]) for s in samples) == 1
        assert max(sum(e["gpu_layers"] > 0 for e in s["engines"]) for s in samples) == 1
        assert all(e["gpu_layers"] == 0 for e in seen.values() if e["role"] != "gemma")
        assert max(s["vram_mib"] for s in samples) <= 3500
        assert min(s["ram_available_mib"] for s in samples) >= 3072
    except Exception as exc:
        failure = f"{type(exc).__name__}: {exc}"
        if test is not None and test.poll() is None:
            terminate_owned(test)
    finally:
        monitor.terminate()
        monitor.wait()
        report = {"processes": list(seen.values()), "samples": samples, "failure": failure}
        (out / "result.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    if samples:
        print("Pico VRAM", max(s["vram_mib"] for s in samples),
              "MiB; RAM disponible mínima", min(s["ram_available_mib"] for s in samples), "MiB")
    if failure:
        raise SystemExit(failure)


if __name__ == "__main__":
    main()
