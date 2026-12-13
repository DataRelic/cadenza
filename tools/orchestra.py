# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "soundfile==0.13.1"]
# ///
"""Render a seated orchestra from a single concert-pitch timeline."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from functools import lru_cache
import json
from pathlib import Path
import sys
from zlib import crc32

import numpy as np
from scipy import ndimage, signal
import soundfile as sf

from mix import RATE, encode, master, room
from orchestra_sources import Key, library
from vsco_sources import fetch


@dataclass(frozen=True)
class Player:
    note: dict
    key: Key
    gain: float
    pan: float
    drift: float
    end_velocity: float


def patch(n):
    instrument = n["instrument"]
    if instrument == "Bass trombone":
        instrument = "Trombone"
    if instrument == "Violin" and n["pitch"] >= 90:
        # Keep the very high descant in register using the soloist's top octave.
        instrument = "Solo Violin"
    match n.get("technique"):
        case "pizzicato":
            return instrument, "pluck"
        case "stopped":
            return instrument, "mute"
        case "roll":
            return instrument, "roll"
    if n["family"] == "percussion":
        return instrument, "hit"
    if n.get("stroke") != "slur" and (
        n.get("stroke") == "staccato" or n["durSec"] <= 0.275
    ):
        return instrument, "short"
    return instrument, (
        "vibrato"
        if instrument in ("Violin", "Solo Violin", "Viola", "Cello")
        else "sustain"
    )


def cast(notes, parts, sources):
    """Match dynamics and round robins, accounting for shared staves and unisons."""
    banks = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    for k in sorted(sources):
        # This take settles on A1, a semitone below its labelled A-sharp.
        if k == Key("Tuba", "short", 34, 2, 3):
            continue
        banks[k.instrument, k.articulation][k.root][k.layer].append(k)
    settings = {p["id"]: p for p in parts}
    sizes = Counter((n["part"], n["startSec"]) for n in notes)
    unisons = Counter()
    takes = Counter()
    for n in notes:
        part, pitch, at = n["part"], n["pitch"], n["startSec"]
        inst, stroke = patch(n)
        roots = banks[inst, stroke]
        neighbors = sorted(roots, key=lambda x: (abs(x - pitch), x))
        if not neighbors or abs(neighbors[0] - pitch) > 7:
            raise ValueError(f"No {inst} {stroke} within range for {n['id']} ({pitch})")
        duplicate = unisons[inst, pitch, at]
        unisons[inst, pitch, at] += 1
        root = neighbors[0]
        if duplicate and len(neighbors) > 1 and abs(neighbors[1] - pitch) <= 3:
            root = neighbors[1]
        layers = sorted(roots[root])
        v = n["velocity"]
        strength = min(1.0, max(0.0, (v - 46) / 66))
        layer = layers[round((len(layers) - 1) * strength)]
        choices = roots[root][layer]
        count = takes[inst, stroke, root, layer]
        takes[inst, stroke, root, layer] += 1
        key = choices[count % len(choices)]
        p = settings[part]
        gain = 10 ** (p.get("balanceDb", 0) / 20) * (v / 90) ** 1.18
        gain *= sizes[part, at] ** -0.5
        seed = crc32(n["id"].encode())
        gain *= 0.965 + 0.07 * (seed & 255) / 255
        drift = ((seed >> 8 & 255) / 255 - 0.5) * 9
        yield Player(n, key, gain, p.get("pan", 0), drift, n.get("endVelocity", v))


def arrange(notes, parts):
    sources = library()
    players = list(cast(notes, parts, sources))
    keys = {p.key for p in players}
    print(
        f"Preparing {len(keys)} VSCO samples for {len(players)} orchestral attacks",
        flush=True,
    )
    return players, fetch(keys, sources)


@lru_cache(maxsize=448)
def prepare(key, path):
    """Align the acoustic attack. Preserve the recorded decay and tuning character."""
    length = 4.5 if key.articulation in ("roll", "hit", "mute") else 2.2
    rate = sf.info(path).samplerate
    wave, _ = sf.read(
        path, frames=round(rate * length), always_2d=True, dtype="float32"
    )
    if wave.shape[1] == 1:
        wave = np.repeat(wave, 2, axis=1)
    wave = signal.sosfilt(
        signal.butter(2, 27, fs=rate, btype="highpass", output="sos"), wave, axis=0
    ).astype("float32")
    # Retain space around the recording, but place each player from the same
    # centre line. The source sessions have very different microphone spacing.
    mid = wave.mean(axis=1)
    wave *= 0.54
    wave += 0.46 * mid[:, None]
    onset = mid[: round(rate * 0.68)]
    rms2 = ndimage.uniform_filter1d(onset**2, round(0.005 * rate))
    peak = np.percentile(rms2, 96)
    if peak < 1e-10:
        raise ValueError(f"Silent attack in {path.name}")
    start = max(0, int(np.argmax(rms2 >= 0.064 * peak)) - round(0.003 * rate))
    wave = wave[start:].copy()
    detune = 0.0
    if key.articulation not in ("hit", "roll"):
        body = mid[
            start : start
            + round(rate * (0.3 if key.articulation in ("pluck", "short") else 0.68))
        ]
        spectrum = abs(np.fft.rfft(body * np.hanning(len(body)), rate * 2))
        cents = np.arange(-62, 63)
        bins = 880 * 2 ** ((key.root - 69 + cents / 100) / 12)
        harmonics = sum(
            np.sqrt(
                spectrum[np.minimum(len(spectrum) - 1, np.rint(h * bins).astype(int))]
            )
            / h**0.46
            for h in range(1, 8)
        )
        detune = 0.84 * cents[harmonics.argmax()]
    return wave, rate, detune


def envelope(p):
    """Sound lengths, including the releases that ring across a written rest."""
    n = p.note
    d = n["durSec"]
    stroke = p.key.articulation
    if stroke == "hit":
        if n["instrument"] == "Cymbals":
            return min(0.32, d), 1.53
        if n["instrument"] == "Bass drum":
            return 0.17, 0.89
        return min(d, 0.25), 0.51
    if stroke == "roll":
        return d, 0.15
    if stroke == "pluck":
        return min(d + 0.045, 0.34), 0.34
    if stroke == "short":
        detached = n.get("stroke") == "staccato"
        return min(0.215, d * (0.52 if detached else 0.78)), min(0.19, 0.035 + 0.37 * d)
    if n.get("stroke") == "slur":
        return d * 0.96, min(0.105, 0.025 + d * 0.23)
    return d * 0.91, min(0.21, 0.036 + d * 0.29)


def voice(player, paths):
    n, key = player.note, player.key
    src, rate, detune = prepare(key, paths[key])
    speed = (
        rate
        / RATE
        * 2 ** ((n["pitch"] - key.root + (player.drift - detune) / 100) / 12)
    )
    sustain, release = envelope(player)
    count = round(RATE * (sustain + release))
    size = min(len(src), round(count * speed) + 2)
    if size < round(RATE * sustain * speed) and key.articulation not in (
        "short",
        "pluck",
        "hit",
    ):
        raise ValueError(f"Sample too short at {n['id']}")
    t = np.arange(count) * speed
    indices = np.arange(size)
    wave = np.stack([np.interp(t, indices, ch, right=0) for ch in src[:size].T], axis=1)
    # A quiet breath or scrape can precede the actual body of a note.
    probe = wave[: round(min(0.185, n["durSec"]) * RATE)].mean(axis=1)
    power = ndimage.uniform_filter1d(probe**2, round(0.005 * RATE))
    skip = max(0, int(np.argmax(power > 0.067 * power.max())) - round(0.006 * RATE))
    wave = wave[skip:]
    if len(wave) < 0.02 * RATE:
        raise ValueError(f"No attack in {n['id']}")
    rise = round(
        RATE * (0.0015 if key.articulation in ("hit", "pluck", "short") else 0.005)
    )
    wave[:rise] *= np.sin(np.linspace(0, np.pi / 2, rise))[:, None] ** 2
    tail = min(round(release * RATE), len(wave) // 2 if skip else len(wave))
    wave[-tail:] *= np.cos(np.linspace(0, np.pi / 2, tail))[:, None] ** 2
    if key.articulation == "roll":
        target = (player.end_velocity / n["velocity"]) ** 1.18
        wave *= np.interp(np.arange(len(wave)), [0, sustain * RATE], [1, target])[
            :, None
        ]
    # Match body levels across sessions and leave the struck transients intact.
    body = wave[: round(0.35 * RATE)]
    power = ndimage.uniform_filter1d((body**2).mean(axis=1), round(0.018 * RATE))
    volume = max(1e-7, np.sqrt(np.percentile(power, 82)))
    gain = player.gain / volume
    if key.articulation == "roll":
        gain *= 0.94 * max(1, target**0.25)
    if key.articulation == "hit":
        gain *= 0.72
    pan = np.sqrt([1 - player.pan, 1 + player.pan])
    return (gain * pan * wave).astype("float32")


def render(data, settings):
    players, paths = arrange(data["notes"], settings["parts"])
    dry = np.zeros((round(RATE * data["durationSec"]), 2), dtype="float32")
    for p in players:
        i = round(RATE * p.note["startSec"])
        wave = voice(p, paths)
        dry[i : i + len(wave)] += wave
    prepare.cache_clear()
    return concert(dry, settings)


def concert(dry, settings):
    # Ride the hall fader across phrases. Open up the quiet solos without
    # chasing individual notes or suppressing the long crescendo.
    frame = RATE // 10
    starts = np.arange(0, len(dry), frame)
    energy = np.add.reduceat((dry**2).mean(axis=1), starts) / frame
    power = ndimage.gaussian_filter1d(energy, sigma=7)
    lift = np.clip(-3.85 * np.log10(0.01 + power / 4.5), 0, 6.4)
    # The control curve is in decibels per decade of power.
    gain = np.interp(np.arange(len(dry)), starts + frame // 2, 10 ** (lift / 20))
    dry *= gain.astype("float32")[:, None]
    mix = room(dry, settings["room"])
    warm = signal.sosfilt(
        signal.butter(1, 2700, fs=RATE, btype="lowpass", output="sos"), mix, axis=0
    )
    return master((0.76 * mix + 0.24 * warm).astype("float32"), settings["gainDb"])


if __name__ == "__main__":
    data = json.loads(Path(sys.argv[1]).read_text())
    encode(
        render(data, json.loads(sys.argv[4])),
        Path(sys.argv[2]),
        json.loads(sys.argv[3]),
        "Performed with VSCO 2 Community Edition, CC0. Sam Gossner and Simon Dalzell, edited by Elan Hickler. https://versilian-studios.com/vsco-community/",
    )
