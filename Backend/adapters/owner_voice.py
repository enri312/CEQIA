"""CPU-only speaker and personal keyword comparison. No audio written here."""
import hashlib
import io
import json
from pathlib import Path
import sys
import wave

import numpy as np
import sherpa_onnx
import win32crypt

MODEL = "3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx"
DIGEST = "98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5"


def extractor(home):
    model = home / MODEL
    if hashlib.sha256(model.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Modelo de voz incorrecto")
    config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(
        model=str(model), num_threads=2, provider="cpu")
    return sherpa_onnx.SpeakerEmbeddingExtractor(config)


def trim(wav):
    with wave.open(io.BytesIO(wav), "rb") as src:
        if (src.getframerate(), src.getsampwidth(), src.getnchannels()) != (16000, 2, 1):
            raise ValueError("Se esperaba PCM mono a 16 kHz")
        x = np.frombuffer(src.readframes(16000 * 60), dtype="<i2").astype(np.float32) / 32768
    if len(x) < 3200:
        return None
    # Remove sub-bass rumble before looking for the first/last speech frames.
    frequencies = np.fft.rfftfreq(len(x), 1/16000)
    highpass = np.clip((frequencies - 85) / 40, 0, 1)
    x = np.fft.irfft(np.fft.rfft(x) * highpass, n=len(x)).astype(np.float32)
    speech = np.fft.irfft(np.fft.rfft(x) * np.clip((frequencies - 190) / 70, 0, 1), n=len(x))
    frames = speech[:len(x)//320*320].reshape(-1, 320)
    energy = np.sqrt(np.mean(frames**2, axis=1))
    peak = energy.max()
    threshold = max(.0025, peak*.065, min(peak*.22, np.percentile(energy, 20)*2.4))
    # Ignore isolated clicks away from the utterance.
    mask = energy > threshold
    active = np.flatnonzero(mask & (np.convolve(mask.astype(int), np.ones(7), "same") >= 3))
    if len(active) < 6:
        return None
    # MediaRecorder adds near-silence at the edges. With many quiet frames
    # the percentile floor collapses. Trim only weak edges, never an interior
    # pause or a second strong syllable.
    if active[-1] - active[0] > 40:
        core = np.flatnonzero(energy >= max(threshold, peak*.17))
        if len(core) >= 6 and core[-1] - core[0] < 40:
            active = core
    return x[max(0, active[0]-6)*320:(active[-1]+6)*320]


def unit(x):
    norm = np.linalg.norm(x)
    if not np.isfinite(norm) or norm < 1e-6:
        raise ValueError("Muestra insuficiente")
    return x / norm


def embedding(engine, x):
    stream = engine.create_stream()
    stream.accept_waveform(16000, x)
    stream.input_finished()
    if not engine.is_ready(stream):
        raise ValueError("Muestra demasiado breve")
    return unit(np.asarray(engine.compute(stream)))


def pattern(x):
    # Relative log energy in 32 frequency bands, one frame every 20 ms.
    frames = np.lib.stride_tricks.sliding_window_view(x, 512)[::320]
    energy = abs(np.fft.rfft(frames * np.hanning(512)))**2
    edges = np.round(np.geomspace(8, 240, 33)).astype(int) - 7
    bands = np.add.reduceat(energy[:, :edges[-1]], edges[:-1], axis=1)
    log = np.log(bands + max(1e-9, bands.max()*1e-6))
    log -= log.mean(axis=1, keepdims=True)
    return log / np.maximum(np.linalg.norm(log, axis=1, keepdims=True), 1e-6)


def distance(a, b):
    # Full-utterance dynamic time warping. A matching prefix is insufficient.
    costs = 1 - a @ b.T
    row = np.full(len(b)+1, np.inf)
    row[0] = 0
    for i, line in enumerate(costs):
        nxt = np.full_like(row, np.inf)
        for j, cost in enumerate(line):
            if abs(i/len(a) - j/len(b)) < .28:
                nxt[j+1] = cost + min(row[j], row[j+1] + .04, nxt[j] + .04)
        row = nxt
    return float(row[-1] / max(len(a), len(b)))


def enroll(engine, references):
    if len(references) != 6 or any(x is None for x in references):
        raise ValueError("Faltan tomas válidas")
    if any(len(x) < 16000 for x in references[:3]):
        raise ValueError("Las referencias deben tener al menos un segundo")
    median = np.median([len(x) for x in references[3:]])
    # A participant may read the whole instruction on one take.
    short = [x for x in references[3:] if 4000 <= len(x) <= 32000 and .6 <= len(x)/median <= 1.55]
    if len(short) < 2:
        raise ValueError("Repetí el nombre sin otras palabras")
    speakers = [embedding(engine, x) for x in references[:3] + short]
    names = [pattern(x) for x in short]
    if min(speakers[i] @ speakers[j] for i, j in [(0,1), (0,2), (1,2)]) < .38:
        raise ValueError("Las tres referencias no son consistentes")
    pairs = [distance(a, b) for i, a in enumerate(names) for b in names[:i]]
    if np.median(pairs) > .33:
        raise ValueError("Las repeticiones del nombre difieren demasiado")
    return dict(version=1, speaker=unit(np.mean(speakers[:3],axis=0)).tolist(),
                keyword=unit(np.mean(speakers[3:],axis=0)).tolist(),
                patterns=[a.tolist() for a in names],
                limit=float(np.clip(np.median(pairs)*1.5, .18, .30)))


def compare(engine, profile, x):
    if x is None:
        return "uncertain", 0., 0., 1.
    voice = embedding(engine, x)
    score = float(voice @ profile["speaker"])
    named = float(voice @ profile["keyword"])
    error = 1.
    if len(x) <= 32000 and named >= .42 and score >= .40:
        query = pattern(x)
        errors = [distance(query, np.asarray(ref)) if .60 <= len(query)/len(ref) <= 1.55
                  else 1. for ref in profile["patterns"]]
        error = float(np.median(errors))
        if error <= profile["limit"]:
            return "wake", score, named, error
    return ("match" if score >= .48 else "uncertain"), score, named, error


def load(path):
    _, raw = win32crypt.CryptUnprotectData(path.read_bytes(), None, None, None, 1)
    profile = json.loads(raw)
    if profile["version"] != 1:
        raise ValueError("Perfil incompatible")
    return profile


def main():
    mode, home, profile_path, *args = sys.argv[1:]
    engine = extractor(Path(home))
    path = Path(profile_path)
    if mode == "check":
        result = compare(engine, load(path), trim(sys.stdin.buffer.read(1924096)))
        print(result[0])
    elif mode == "enroll":
        folder = Path(args[0])
        if (folder/"ready").read_text(encoding="ascii") != "approved":
            raise ValueError("Falta guardar la captura")
        refs = [trim((folder/f"{i:02}.wav").read_bytes()) for i in range(6)]
        if len(args) == 2:
            names = Path(args[1])
            if (names/"ready").read_text(encoding="ascii") != "approved":
                raise ValueError("Falta aprobar las muestras del nombre")
            refs[3:] = [trim((names/f"{i:02}.wav").read_bytes()) for i in range(3)]
        profile = enroll(engine, refs)
        encrypted = win32crypt.CryptProtectData(json.dumps(profile).encode(), None, None, None, None, 1)
        with path.open("xb") as target:
            target.write(encrypted)
        print("Perfil local creado")
    else:
        raise ValueError("Modo inválido")


if __name__ == "__main__":
    main()
