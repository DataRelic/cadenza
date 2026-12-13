# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "soundfile==0.13.1"]
# ///
"""Render Cadenza events to a seekable stereo master on a 48 kHz sample grid."""

from functools import lru_cache
import json
from pathlib import Path
import sys

import numpy as np
from scipy import signal
import soundfile as sf

from mix import RATE, room, master, encode
from piano_sources import Sample, fetch_samples


def key(note: dict) -> tuple[int, int]:
    """Nearest minor-third root, with two semitones of total transposition range."""
    return round(note["pitch"] / 3) * 3, min(
        16, max(2, 2 * round(note["velocity"] / 16))
    )


@lru_cache(maxsize=128)
def load(sample: Sample, semitones: int, length: int) -> np.ndarray:
    audio, rate = sf.read(sample.path, frames=(length + 1) * RATE, dtype="float32")
    if rate != RATE or audio.shape[1] != 2:
        raise ValueError(f"Unexpected sample format in {sample.path}")
    # Locate hammer contact near the SFZ's per-sample offset. Retain 2 ms of
    # preroll, including the low strings' slower attack, with a quiet fade-in.
    window = np.abs(audio[: sample.offset + RATE // 16]).max(axis=1)
    contact = int(np.argmax(window >= 0.05 * window.max()))
    audio = audio[max(0, contact - RATE // 500) :]
    audio[:64] *= np.linspace(0, 1, 64)[:, None]
    speed = 2 ** ((semitones + sample.cents / 100) / 12)
    audio = signal.resample_poly(audio, 10000, round(speed * 10000), axis=0)
    # Tame the very wide close-mic image without collapsing the stereo field.
    audio = 0.79 * audio + 0.21 * audio[:, ::-1]
    level = np.sqrt(np.mean(audio[: RATE // 2] ** 2))
    return audio * (0.065 / level) ** 0.72


def render(events: dict, piano: dict) -> np.ndarray:
    notes = events["notes"]
    keys = {key(note) for note in notes}
    print(
        f"Preparing {len(keys)} Salamander samples for {len(notes)} attacks", flush=True
    )
    samples = fetch_samples(keys)
    out = np.zeros((round(RATE * events["durationSec"]), 2), dtype="float32")
    for note in notes:
        root, layer = key(note)
        pitch = note["pitch"]
        # The sample continues to resonate after the damper returns. The long
        # written bass notes have a firmer damping curve than the upper voice.
        contact = round(note["startSec"] * RATE)
        held = round(note.get("holdSec", note["durSec"]) * RATE)
        release = piano.get("releaseSec", 0.73 if note["durSec"] > 0.75 else 1.38)
        count = min(len(out) - contact, held + round(release * RATE))
        wave = load(samples[root, layer], pitch - root, 1 + count // RATE)
        count = min(count, len(wave))
        gain = (note["velocity"] / 58) ** 1.45
        if note["staff"] == 2:
            gain *= 0.84
        if count > held:
            envelope = np.ones(count, dtype="float32")
            envelope[held:] = np.exp(-6.91 * np.arange(count - held) / (release * RATE))
            out[contact : contact + count] += gain * wave[:count] * envelope[:, None]
        else:
            out[contact : contact + count] += gain * wave[:count]
    return out


if __name__ == "__main__":
    data = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    settings = json.loads(sys.argv[4])
    mix = room(render(data, settings), settings.get("room", 1.0))
    encode(
        master(mix, settings.get("gainDb", 0)),
        Path(sys.argv[2]),
        json.loads(sys.argv[3]),
        "Retuned and mixed from Salamander Grand Piano v3 by Alexander Holm, "
        "mapped by kinwie. https://github.com/sfzinstruments/SalamanderGrandPiano "
        "CC BY 3.0 https://creativecommons.org/licenses/by/3.0/",
    )
