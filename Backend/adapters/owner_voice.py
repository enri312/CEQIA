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
import pywintypes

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
    positions = np.arange(len(b)) / len(b)
    for i, line in enumerate(costs):
        # A row can enter diagonally or vertically, then move right.
        # Prefix sums let NumPy compute all horizontal paths in one pass.
        entry = line + np.minimum(row[:-1], row[1:] + .04)
        outside = np.abs(i/len(a) - positions) >= .28
        entry[outside] = np.inf
        cumulative = np.cumsum(line + .04)
        row[0] = np.inf
        row[1:] = cumulative + np.minimum.accumulate(entry - cumulative)
        row[1:][outside] = np.inf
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


COMMANDS = {"discord": (0, 5), "spotify": (1, 3), "chrome": (2, 4)}


def command_audio(x):
    if x is None or len(x) > 5 * 16000:
        return None
    frames = x[:len(x)//320*320].reshape(-1, 320)
    rms = np.sqrt(np.mean(frames**2, axis=1))
    active = np.flatnonzero(rms > rms.max() * .14)
    groups = np.split(active, np.where(np.diff(active) > 16)[0]+1)
    # Never join distinct speech segments or cut out an interior negation.
    speech = [g for g in groups if len(g) >= 14]
    if len(speech) != 1:
        return None
    group = speech[0]
    clip = x[max(0, group[0]-3)*320:(group[-1]+4)*320]
    return clip if 12800 <= len(clip) <= 48000 else None


def enroll_commands(engine, owner, folder, target):
    if (folder / "ready").read_text(encoding="ascii") != "commands-v1":
        raise ValueError("Falta aprobar las órdenes")
    profile = load(owner)
    patterns = {}
    for name, indices in COMMANDS.items():
        pair = []
        for i in indices:
            clip = command_audio(trim((folder / f"{i:02}.wav").read_bytes()))
            if compare(engine, profile, clip)[0] != "match":
                raise ValueError(f"Repetí la referencia {i+1} de {name}")
            pair.append(pattern(clip))
        if distance(*pair) > .24:
            raise ValueError(f"Las referencias de {name} son demasiado diferentes")
        patterns[name] = [p.tolist() for p in pair]
    data = dict(version=1, owner=hashlib.sha256(owner.read_bytes()).hexdigest(), apps=patterns)
    encrypted = win32crypt.CryptProtectData(json.dumps(data).encode(), None, None, None, None, 1)
    with target.open("xb") as dest:
        dest.write(encrypted)


def candidate(query, apps):
    ranked = []
    for name in COMMANDS:
        a, b = (np.asarray(ref) for ref in apps[name])
        if not all(.70 <= len(query)/len(ref) <= 1.35 for ref in (a, b)):
            continue
        errors = [distance(query, ref) for ref in (a, b)]
        ranked.append((sum(errors)/2, name, max(errors), a, b))
    if not ranked:
        return None
    ranked.sort(key=lambda item: item[0])
    mean, name, worst, a, b = ranked[0]
    limit = np.clip(1.25 * distance(a, b), .18, .215)
    margin = ranked[1][0] - mean if len(ranked) > 1 else 1.
    if worst > .24 or mean > .215 or margin < .012:
        return None
    if mean <= limit and margin >= .03:
        return name
    # Denoising can change consonants in the common "CEQIA, abre" prefix.
    # Require independent agreement on the ending before offering a close call.
    def suffix(pair):
        tail = query[round(len(query)*.55):]
        return min(distance(tail, ref[round(len(ref)*.55):]) for ref in pair)

    best = suffix((a, b))
    if best > .215 or any(suffix(row[3:]) < best + .04 for row in ranked[1:]):
        return None
    return name


def check(engine, owner, x):
    profile = load(owner)
    companion = owner.with_name("voice-commands-v1.dpapi")
    if companion.is_file():
        clip = command_audio(x)
        if clip is not None:
            try:
                commands = load(companion)
            except (OSError, ValueError, KeyError, pywintypes.error):
                commands = None
            if commands and commands["owner"] == hashlib.sha256(owner.read_bytes()).hexdigest():
                name = candidate(pattern(clip), commands["apps"])
                if name and compare(engine, profile, clip)[0] == "match":
                    return name
    return compare(engine, profile, x)[0]


def confirmation_clip(x):
    clip = command_audio(x)
    if clip is None:
        return None
    # Do not discard an earlier word such as "no" after a pause.
    offset = (clip.ctypes.data - x.ctypes.data) // x.itemsize
    frames = x[:len(x)//320*320].reshape(-1, 320)
    rms = np.sqrt(np.mean(frames**2, axis=1))
    tail = rms[(offset + len(clip))//320:]
    if offset > 3200 or np.count_nonzero(tail > rms.max()*.14) >= 3:
        return None
    return clip


def enroll_confirmation(engine, owner, folder, target):
    if (folder / "ready").read_text(encoding="ascii") != "confirmation-v1":
        raise ValueError("Falta aprobar la calibración")
    profile = load(owner)
    samples = []
    for i in range(6):
        clip = confirmation_clip(trim((folder / f"{i:02}.wav").read_bytes()))
        if compare(engine, profile, clip)[0] != "match":
            raise ValueError(f"Repetí la referencia {i+1}")
        samples.append(pattern(clip))
    yes, no = samples[::2], samples[1::2]
    for group in (yes, no):
        if max(distance(a, b) for i, a in enumerate(group) for b in group[:i]) > .23:
            raise ValueError("Referencias inconsistentes")
    if any(affirmative(ref, yes, no) for ref in no) or not all(affirmative(ref, yes, no) for ref in yes):
        raise ValueError("No se distinguen las negaciones")
    data = dict(version=1, owner=hashlib.sha256(owner.read_bytes()).hexdigest(),
                yes=[p.tolist() for p in yes], no=[p.tolist() for p in no])
    encrypted = win32crypt.CryptProtectData(json.dumps(data).encode(), None, None, None, None, 1)
    with target.open("xb") as dest:
        dest.write(encrypted)


def affirmative(query, yes, no):
    if len(yes) != 3 or len(no) != 3:
        return False
    if not .65 <= len(query)/np.median([len(ref) for ref in yes]) <= 1.35:
        return False

    def scores(ref):
        ref = np.asarray(ref)
        return (distance(query, ref),
                distance(query[:round(.4*len(query))], ref[:round(.4*len(ref))]))

    positive = np.array([scores(ref) for ref in yes])
    negative = np.array([scores(ref) for ref in no])
    full, prefix = positive.min(axis=0)
    veto_full, veto_prefix = negative.min(axis=0)
    return (np.median(positive[:, 0]) <= .20 and full <= .17 and prefix <= .24
            and full + .008 < veto_full and prefix + .045 < veto_prefix)


def confirm(engine, owner, x):
    clip = confirmation_clip(x)
    if clip is None:
        return "uncertain"
    profile = load(owner)
    data = load(owner.with_name("voice-confirm-v1.dpapi"))
    if (data["owner"] == hashlib.sha256(owner.read_bytes()).hexdigest()
            and affirmative(pattern(clip), data["yes"], data["no"])
            and compare(engine, profile, clip)[0] == "match"):
        return "confirm"
    return "uncertain"


def serve(engine, owner, stream):
    # One process per voice session. Exactly one reply per framed PCM request.
    while True:
        header = stream.read(5)
        if not header:
            return
        if len(header) != 5 or header[0] not in (0, 1):
            raise ValueError("Cabecera inválida")
        size = int.from_bytes(header[1:], "little")
        if not 44 < size <= 1924096:
            raise ValueError("Tamaño de audio inválido")
        wav = stream.read(size)
        if len(wav) != size:
            raise ValueError("Audio incompleto")
        try:
            result = (confirm if header[0] else check)(engine, owner, trim(wav))
        except (ValueError, OSError, KeyError, pywintypes.error, wave.Error):
            result = "error"
        del wav
        print(result, flush=True)


def main():
    mode, home, profile_path, *args = sys.argv[1:]
    engine = extractor(Path(home))
    path = Path(profile_path)
    if mode == "serve":
        serve(engine, path, sys.stdin.buffer)
    elif mode == "confirmation":
        enroll_confirmation(engine, path, Path(args[0]), Path(args[1]))
        print("Confirmación local calibrada")
    elif mode == "check":
        print(check(engine, path, trim(sys.stdin.buffer.read(1924096))))
    elif mode == "commands":
        enroll_commands(engine, path, Path(args[0]), Path(args[1]))
        print("Referencias locales creadas")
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
