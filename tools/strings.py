"""Choose and render bowed solo or section strings."""

from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from zlib import crc32

import numpy as np

from mix import RATE
from sampler import sample, tighten, vol
from vsco_sources import Key


@dataclass(frozen=True)
class Bow:
    note: dict
    attack: Key | None
    sustain: Key | None
    gain: float
    pan: float


def arrange(notes, settings, sources):
    """Choose a section, alternation and dynamic layer for each bow stroke."""
    chord_sizes = Counter((n["part"], n["startSec"]) for n in notes)
    unisons = Counter()
    strokes = Counter()
    bows = []

    @lru_cache(maxsize=None)
    def neighbors(instrument, long, pitch):
        roots = {
            k.root for k in sources if k.instrument == instrument and k.long == long
        }
        if not roots:
            raise ValueError(f"No {instrument} section in the sample index")
        ordered = sorted(roots, key=lambda r: (abs(r - pitch), r))
        if abs(ordered[0] - pitch) > 4:
            raise ValueError(f"Pitch {pitch} outside {instrument} coverage")
        return ordered

    for n in notes:
        part = n["part"]
        p = settings[part]
        inst = "Solo Violin" if p.get("solo") else n["instrument"]
        pitch = n["pitch"]
        stroke = n.get("stroke")
        velocity = n["velocity"]
        length = n["durSec"]
        key = (inst, pitch, n["startSec"])
        # Two violin desks in unison need different recorded waves.
        second = unisons[key] > 0
        unisons[key] += 1
        voices = chord_sizes[part, n["startSec"]]
        strokes[part, pitch] += 1
        count = strokes[part, pitch]
        layer = 2 if velocity >= 70 else 1
        if stroke == "measured":
            layer = 2 if count % 8 in (1, 3, 7) and velocity > 54 else 1
        if stroke == "grace":
            layer = 1

        def choose(long):
            roots = neighbors(inst, long, pitch)
            offset = second or (stroke == "measured" and count % 7 == 0)
            root = roots[1] if offset and abs(roots[1] - pitch) <= 4 else roots[0]
            take = 1 if long else 1 + ((count + second) % 2)
            return Key(inst, "vibrato" if long else "short", root, layer, take)

        fingered = p.get("solo") and stroke in ("trill", "grace")
        sustain = fingered or length >= 0.31 or stroke == "slur" and length > 0.12
        level = 10 ** (p.get("balanceDb", 0) / 20) * (velocity / 90) ** 1.42
        level *= voices**-0.55
        if stroke == "measured":
            level *= 0.53
        elif stroke in ("grace", "trill"):
            level *= 0.86
        elif length < 0.26 and not stroke:
            level *= 0.85
        bows.append(
            Bow(
                n,
                None if fingered else choose(False),
                choose(True) if sustain else None,
                level,
                p.get("pan", 0),
            )
        )
    return bows


def voice(bow: Bow, paths):
    """Mix a short bow attack with a tuned, separately shaped sustain."""
    n = bow.note
    d = n["durSec"]
    pitch = n["pitch"]
    stroke = n.get("stroke")
    s = stroke == "slur"
    # Stable per-event variation also permits isolated checks after encoding.
    rng = np.random.default_rng(crc32(n["id"].encode()))
    drift = rng.uniform(-2.5, 2.5)
    g = bow.gain * rng.uniform(0.94, 1.06)
    if not bow.attack:
        # A soloist fingers the turn under a single bow. Take adjoining
        # fragments from the body of the tone and crossfade at each change.
        width = min(d * 0.3, 0.028)
        t = np.arange(round(RATE * (d + width))) / RATE
        offset = 0.24 + n["startSec"] - n["glyphs"][0]["startSec"]
        wave = sample(paths, bow.sustain, pitch, len(t), drift, offset)
        wave /= vol(wave)
        edge = np.minimum(t, d + width - t)
        wave *= np.sin(np.minimum(1, edge / width) * np.pi / 2)[:, None]
        wave *= np.sqrt(np.array([1 - bow.pan, 1 + bow.pan]))
        return (wave * g * 0.88).astype("float32")
    if stroke in ("trill", "grace"):
        hold = d * 0.96
        tail = 0.058
    elif stroke == "staccato":
        hold = d * 0.54
        tail = 0.075
    elif s:
        hold = d * 0.995
        tail = 0.10
    elif d >= 0.4:
        hold = d * (0.78 if d < 0.55 else 0.93)
        tail = 0.132
    else:
        hold = d * 0.82
        tail = 0.092
    t = np.arange(round(RATE * (hold + tail))) / RATE
    env = np.cos(np.clip((t - hold) / tail, 0, 1) * np.pi / 2) ** 2
    start = sample(paths, bow.attack, pitch, len(t), drift, 0.029 if d < 0.151 else 0.0)
    start = start / vol(start[: round(0.19 * RATE)])
    att = 0.009 if d < 0.15 else (0.018 if s else 0.007)
    transient = np.sin(np.clip(t / att, 0, 1) * np.pi / 2) ** 2
    if bow.sustain:
        sustain = sample(
            paths, bow.sustain, pitch, len(t), drift, rng.uniform(0.012, 0.14)
        )
        sustain /= vol(sustain[: round(hold * RATE)])
        sustain *= (
            np.sin(np.clip(t / (0.044 if s else 0.061), 0, 1) * np.pi / 2)[:, None]
            ** 1.5
        )
        a = 0.37 if s else 0.85
        body = 0.85 if s else 0.73
        wave = (a * np.exp(-np.maximum(t - 0.07, 0) / 0.078) * transient)[
            :, None
        ] * start + body * sustain
        if d > 0.45:
            wave *= np.interp(
                t / d, [0, 0.15, 0.54, 0.91, 1.12], [0.78, 1.01, 1.05, 0.87, 0.79]
            )[:, None]
    else:
        wave = start * transient[:, None]
    if d < 0.151 and stroke != "measured":
        g *= 1.08
    wave *= env[:, None]
    wave = tighten(wave, d)
    wave = wave.mean(axis=1, keepdims=True) * 0.46 + wave * 0.54
    wave *= np.sqrt(np.array([1 - bow.pan, 1 + bow.pan]))
    return (wave * g).astype("float32")
