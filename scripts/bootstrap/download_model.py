"""Descargador de Modelos GGUF Directo para CEQIA (Sin Ollama).

Descarga modelos GGUF oficiales desde Hugging Face directamente a la carpeta
de modelos de CEQIA con barra de progreso y reanudación de descarga.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys
import time
import urllib.request
import urllib.error

# Fuentes recomendadas para Qwen (ModelScope como fuente primaria estable y sin bloqueos de red)
DEFAULT_MODELS = {
    "qwen3.5-4b": {
        "repo": "unsloth/Qwen3.5-4B-GGUF",
        "file": "Qwen3.5-4B-Q4_K_M.gguf",
        "url": "https://modelscope.cn/models/unsloth/Qwen3.5-4B-GGUF/resolve/master/Qwen3.5-4B-Q4_K_M.gguf",
        "sha256": "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
        "subfolder": "qwen3.5-4b"
    },
    "qwen2.5-coder-3b": {
        "repo": "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF",
        "file": "qwen2.5-coder-3b-instruct-q4_k_m.gguf",
        "url": "https://modelscope.cn/models/Qwen/Qwen2.5-Coder-3B-Instruct-GGUF/resolve/master/qwen2.5-coder-3b-instruct-q4_k_m.gguf",
        "sha256": "724fb256bec1ff062b2f65e4569e871ad2e95ab2a3989723d1769c54294730b7",
        "subfolder": "qwen"
    },
    "qwen2.5-3b": {
        "repo": "Qwen/Qwen2.5-3B-Instruct-GGUF",
        "file": "qwen2.5-3b-instruct-q4_k_m.gguf",
        "url": "https://modelscope.cn/models/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/master/qwen2.5-3b-instruct-q4_k_m.gguf",
        "sha256": "626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d",
        "subfolder": "qwen2.5-3b"
    }
}


def resolve_models_dir() -> Path:
    """Detecta la carpeta oficial de modelos (D:/Alice-model-evaluation/models o runtime/inference/models)."""
    env_explicit = os.environ.get("NYXIA_INFERENCE_HOME") or os.environ.get("CEQIA_INFERENCE_HOME")
    if env_explicit:
        p = Path(env_explicit) / "models"
        if p.exists():
            return p

    legacy_dir = Path("D:/Alice-model-evaluation/models")
    if legacy_dir.exists():
        return legacy_dir

    local_dir = Path(__file__).resolve().parent.parent.parent / "runtime" / "inference" / "models"
    local_dir.mkdir(parents=True, exist_ok=True)
    return local_dir


def format_bytes(num_bytes: int) -> str:
    """Formatea bytes a KB, MB o GB legibles."""
    if num_bytes < 1024:
        return f"{num_bytes} B"
    elif num_bytes < 1024 * 1024:
        return f"{num_bytes / 1024:.1f} KB"
    elif num_bytes < 1024 * 1024 * 1024:
        return f"{num_bytes / (1024 * 1024):.1f} MB"
    else:
        return f"{num_bytes / (1024 * 1024 * 1024):.2f} GB"


def download_file(url: str, destination: Path, max_retries: int = 30) -> None:
    """Descarga un archivo con soporte de reanudación automática y tolerancia a fallos de red."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    temp_destination = destination.with_suffix(destination.suffix + ".part")

    retries = 0
    total_size = 0
    chunk_size = 512 * 1024  # 512 KB por chunk

    print(f"[CEQIA] Guardando en: {destination}")

    while retries < max_retries:
        initial_size = 0
        if temp_destination.exists():
            initial_size = temp_destination.stat().st_size

        if total_size and initial_size >= total_size:
            break

        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Nyxia-Model-Downloader/1.0",
                **({"Range": f"bytes={initial_size}-"} if initial_size > 0 else {})
            }
        )

        try:
            with urllib.request.urlopen(req, timeout=60) as response:
                content_length = response.headers.get("Content-Length")
                if content_length is not None:
                    total_size = int(content_length) + initial_size
                elif not total_size:
                    total_size = 0

                status_code = response.getcode()
                mode = "ab" if initial_size > 0 and status_code == 206 else "wb"
                if mode == "wb":
                    initial_size = 0

                downloaded = initial_size
                start_time = time.time()

                if total_size and retries == 0:
                    print(f"[CEQIA] Tamaño total : {format_bytes(total_size)}")
                if initial_size > 0:
                    print(f"\n[CEQIA] Reanudando descarga desde: {format_bytes(initial_size)} (intento {retries + 1}/{max_retries})")

                with open(temp_destination, mode) as f:
                    while True:
                        chunk = response.read(chunk_size)
                        if not chunk:
                            break
                        f.write(chunk)
                        downloaded += len(chunk)

                        elapsed = max(time.time() - start_time, 0.001)
                        speed = (downloaded - initial_size) / elapsed
                        speed_str = f"{format_bytes(int(speed))}/s"

                        if total_size:
                            pct = (downloaded / total_size) * 100
                            bar_len = 30
                            filled = int(bar_len * downloaded / total_size)
                            bar = "=" * filled + "-" * (bar_len - filled)
                            sys.stdout.write(
                                f"\r[CEQIA] [{bar}] {pct:5.1f}% ({format_bytes(downloaded)} / {format_bytes(total_size)}) @ {speed_str} "
                            )
                        else:
                            sys.stdout.write(f"\r[CEQIA] Descargados {format_bytes(downloaded)} @ {speed_str} ")
                        sys.stdout.flush()

                # Si terminó el stream y alcanzamos el total (o no había Content-Length), salimos
                if not total_size or downloaded >= total_size:
                    print("\n[CEQIA] Descarga completada con éxito.")
                    if destination.exists():
                        destination.unlink()
                    temp_destination.rename(destination)
                    return

        except (urllib.error.URLError, TimeoutError, OSError) as err:
            retries += 1
            print(f"\n[CEQIA] Pausa en la red ({err}). Reintentando en 3 segundos... ({retries}/{max_retries})")
            time.sleep(3)
        except Exception as err:
            print(f"\n[CEQIA] ERROR inesperado: {err}")
            sys.exit(1)

    print(f"\n[CEQIA] Se alcanzó el número máximo de reintentos ({max_retries}).")
    sys.exit(1)


def main():
    parser = argparse.ArgumentParser(description="Descargador de Modelos GGUF para CEQIA")
    parser.add_argument(
        "--model",
        default="qwen3.5-4b",
        choices=list(DEFAULT_MODELS.keys()),
        help="Modelo a descargar (por defecto: qwen3.5-4b)"
    )
    parser.add_argument(
        "--url",
        help="URL directa personalizada de un modelo GGUF en Hugging Face"
    )
    parser.add_argument(
        "--dest-folder",
        help="Carpeta destino personalizada dentro del directorio de modelos"
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Verifica si el modelo ya está descargado sin iniciar descarga"
    )
    parser.add_argument(
        "--force", "-f",
        action="store_true",
        help="Sobreescribe el archivo sin pedir confirmación interactiva"
    )

    args = parser.parse_args()
    models_dir = resolve_models_dir()

    if args.url:
        filename = args.url.split("/")[-1].split("?")[0]
        subfolder = args.dest_folder or "custom"
        url = args.url
    else:
        info = DEFAULT_MODELS[args.model]
        filename = info["file"]
        subfolder = args.dest_folder or info["subfolder"]
        url = info["url"]

    target_file = models_dir / subfolder / filename

    if args.check_only:
        if target_file.exists():
            print(f"[CEQIA] Modelo PRESENTE: {target_file} ({format_bytes(target_file.stat().st_size)})")
            sys.exit(0)
        else:
            print(f"[CEQIA] Modelo NO instalado: {target_file}")
            sys.exit(1)

    if target_file.exists() and not args.force:
        print(f"[CEQIA] El modelo ya se encuentra instalado en: {target_file}")
        print(f"[CEQIA] Tamaño: {format_bytes(target_file.stat().st_size)}")
        if not sys.stdin.isatty():
            print("[CEQIA] Modo no interactivo detectado. El modelo existente se conserva (use --force para sobreescribir).")
            return
        choice = input("[CEQIA] ¿Deseas descargarlo de nuevo y sobreescribir? (s/N): ").strip().lower()
        if choice != "s":
            print("[CEQIA] Operación cancelada. El modelo existente se conserva.")
            return

    print(f"[CEQIA] Iniciando descarga de: {filename}")
    print(f"[CEQIA] URL: {url}")
    download_file(url, target_file)
    print(f"[CEQIA] Modelo listo para usar en CEQIA: {target_file}")


if __name__ == "__main__":
    main()
