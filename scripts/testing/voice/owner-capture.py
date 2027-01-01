"""Interactive one-take-at-a-time recorder. No network or automatic capture."""
import argparse
from pathlib import Path
import time
import tkinter as tk
import wave

import numpy as np
import sounddevice as sd

# Three speaker references, three keyword references, then independent checks.
PHRASES = [
    ("Hoy voy a organizar mis tareas para mañana.", 6),
    ("Me gusta conversar con mi asistente en español.", 6),
    ("Desde mi computadora puedo revisar mis recuerdos.", 6),
    ("CEQIA", 3), ("CEQIA", 3), ("CEQIA", 3),
    ("CEQIA", 3),
    ("¿Qué hicimos ayer?", 4),
    ("CEQIA, ¿me escuchás?", 4),
    ("CEQIA, detén la conversación.", 5),
    ("CEQIA, apaga el micrófono.", 5),
    ("La sequía afecta a las plantas.", 5),
    ("No apagues el micrófono.", 4),
]


# Two rounds of references, then separate orders and negative controls.
COMMANDS = [
    f"CEQIA, abre {app}." for app in
    ("Discord", "Spotify", "Google Chrome", "Spotify", "Google Chrome", "Discord",
     "Google Chrome", "Discord", "Spotify")
] + [
    "CEQIA, abre el disco D.",
    "CEQIA, no abras Spotify.",
    "Hablamos de Discord ayer.",
    "CEQIA, abre Spotify.",
    "CEQIA, abre Google Chrome.",
    "CEQIA, abre Discord.",
    "CEQIA, no abras Google Chrome.",
]


CONFIRMATIONS = [
    "Confirmo la apertura.", "No confirmo la apertura.",
    "Confirmo la apertura.", "No confirmo la apertura.",
    "Confirmo la apertura.", "No confirmo la apertura.",
    "CEQIA, abre Discord.", "Confirmo la apertura.",
    "CEQIA, abre Spotify.", "Confirmo la apertura.",
    "CEQIA, abre Google Chrome.", "Confirmo la apertura.",
    "No confirmo la apertura.", "Cancelar.", "Sí.", "No abras nada.",
    "CEQIA, abre el disco D.", "CEQIA, no abras Spotify.",
]


def run(folder, name_only, commands, confirmation):
    if not folder.is_absolute() or folder.exists():
        raise ValueError("Elegí una carpeta privada nueva fuera del repositorio.")
    folder.mkdir(mode=0o700, parents=True)
    root = tk.Tk()
    root.title("CEQIA   ·   Confirmación de voz" if confirmation else "CEQIA   ·   Mis órdenes" if commands else "CEQIA   ·   Calibrar mi voz")
    root.configure(bg="#101c30")
    root.geometry("710x585")
    root.minsize(620, 540)
    root.attributes("-topmost", True)
    root.after(3000, lambda: root.attributes("-topmost", False))
    root.option_add("*Font", "{Segoe UI} 11")
    takes = []
    audio = None
    active = False
    started = 0

    def label(text, size=11, color="#d7e5fb"):
        el = tk.Label(root, text=text, font=("Segoe UI", size), fg=color, bg="#101c30",
                      wraplength=580, justify="center")
        el.pack(pady=6)
        return el

    label("CEQIA    /    MIS ÓRDENES" if commands else "CEQIA    /    MI VOZ", 13, "#55e3d5")
    step = label("")
    phrase = label("", 20, "white")
    state = label("Pulsá Grabar y hablá cuando aparezca el indicador rojo.", 11)
    bar = tk.Canvas(root, width=460, height=8, bg="#243551", highlightthickness=0)
    bar.pack(pady=8)
    keys = tk.Frame(root, bg="#101c30")
    keys.pack(pady=12)

    def draw():
        i = len(takes)
        test = i >= (3 if name_only else 6)
        step.config(text=f"{min(i+1,len(PHRASES))} de {len(PHRASES)}   ·   " +
                    ("Prueba independiente" if test else "Referencia de confirmación" if confirmation else "Referencia de orden" if commands else "Perfil de voz" if not name_only and i < 3 else "Tu pronunciación del nombre"))
        back.config(state="normal" if i else "disabled")
        if i == len(PHRASES):
            phrase.config(text="Tomas completas")
            state.config(text="Pulsá Guardar para autorizar la prueba local.")
            action.config(text="Guardar y probar", command=save)
        else:
            phrase.config(text="Solo la palabra «CEQIA»" if name_only else PHRASES[i][0])
            action.config(text=f"Grabar   ·   {PHRASES[i][1]} s", command=record)

    def save():
        action.config(state="disabled")
        try:
            for i, data in enumerate(takes):
                with wave.open(str(folder / f"{i:02}.wav"), "wb") as fh:
                    fh.setparams((1, 2, 16000, 0, "NONE", ""))
                    fh.writeframes(data.tobytes())
            (folder / "ready").write_text("confirmation-v1" if confirmation else "commands-v1" if commands else "approved", encoding="ascii")
        except OSError:
            state.config(text="No se pudieron guardar las tomas. Revisá el espacio disponible.")
            action.config(state="normal")
            return
        takes.clear()
        phrase.config(text="Listo. Podés cerrar la ventana.")
        state.config(text="Micrófono apagado. Las pruebas continuarán en el equipo.")
        back.config(state="disabled")
        exit_button.config(text="Cerrar")

    def tick():
        nonlocal active, audio
        n = min(len(audio), int((time.monotonic()-started)*16000))
        rms = float(np.sqrt(np.mean(audio[max(0,n-2400):max(1,n)].astype(float)**2)))
        bar.delete("all")
        bar.create_rectangle(0, 0, min(460, rms*.22), 8, fill="#55e3d5")
        state.config(text=f"●   GRABANDO    ·    {(len(audio)-n)/16000:.1f} s", fg="#ff939d")
        if sd.get_stream().active:
            root.after(70, tick)
            return
        active = False
        sd.wait()
        action.config(state="normal")
        back.config(state="normal" if takes else "disabled")
        levels = np.sqrt(np.mean(audio.astype(float).reshape(-1,320)**2, axis=1))
        if np.sum(levels > 80) < (50 if not commands and not name_only and len(takes) < 3 else 9):
            msg = "Se oyó muy poco. Acercate al micrófono y repetí la frase."
        else:
            takes.append(audio)
            msg = "Toma recibida. Pulsá Grabar cuando estés listo."
        state.config(text=msg, fg="#d7e5fb")
        audio = None
        draw()

    def record():
        nonlocal active, started, audio
        if active:
            return
        try:
            audio = sd.rec(PHRASES[len(takes)][1]*16000, samplerate=16000, channels=1, dtype="int16")
        except Exception:
            state.config(text="No se pudo abrir el micrófono predeterminado. Revisá el permiso de Windows.")
            return
        active = True
        started = time.monotonic()
        action.config(state="disabled")
        back.config(state="disabled")
        tick()

    def undo():
        if takes and not active:
            takes.pop()
            state.config(text="Se descartó la última toma. Podés repetirla.")
            draw()

    def close():
        if active:
            sd.stop()
        if not (folder / "ready").exists():
            for i in range(len(PHRASES)):
                (folder / f"{i:02}.wav").unlink(missing_ok=True)
        root.destroy()

    action = tk.Button(keys, width=18, bg="#55e3d5", fg="#081626", pady=9)
    action.pack(side="left", padx=6)
    back = tk.Button(keys, text="Repetir anterior", command=undo, pady=9)
    back.pack(side="left", padx=6)
    label("Decí solo la frase de arriba con tu voz habitual. Para el nombre, usá siempre tu pronunciación natural. La grabación se detiene sola.")
    if commands:
        label("Solo para pruebas. Ninguna frase abrirá aplicaciones. Guardar autoriza comparar tu voz y guardar patrones cifrados en el equipo. Borrá los WAV tras la evaluación. Sin envíos a Fish Audio ni a GitHub.", 10, "#99b6d9")
    else:
        label(f"Al guardar, autorizás la prueba local y el uso de tu perfil en CEQIA. Las tomas temporales se borrarán al terminar la evaluación. Sin envíos a Fish Audio ni a GitHub. Carpeta de prueba: {folder}", 10, "#99b6d9")
    exit_button = tk.Button(root, text="Cancelar y descartar", command=close)
    exit_button.pack(pady=8)
    root.protocol("WM_DELETE_WINDOW", close)
    draw()
    root.mainloop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--name-only", action="store_true")
    group.add_argument("--commands", action="store_true")
    group.add_argument("--confirmation", action="store_true")
    args = parser.parse_args()
    if args.name_only:
        PHRASES = [("CEQIA", 3)] * 5
    if args.commands:
        PHRASES = [(phrase, 5) for phrase in COMMANDS]
    if args.confirmation:
        PHRASES = [(phrase, 4) for phrase in CONFIRMATIONS]
    run(args.folder, args.name_only, args.commands or args.confirmation, args.confirmation)
