"""Tongue a phrase once and change notes under a continuous column of air."""

from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from zlib import crc32

import numpy as np

from mix import RATE
from sampler import sample, tighten, vol
from vsco_sources import Key


@dataclass(frozen=True)
class Breath:
    note: dict
    attack: Key | None
    sustain: Key
    gain: float
    pan: float
    connects: bool


def arrange(notes, settings, sources):
    """Match the player's dynamics to the actual takes at each sampled pitch."""
    repeats = Counter()

    @lru_cache(maxsize=None)
    def variants(instrument, pitch, articulation, strong):
        keys = [
            k
            for k in sources
            if k.instrument == instrument and k.articulation == articulation
        ]
        if not keys:
            raise ValueError(f"No {instrument} {articulation} in the sample index")
        root = min((k.root for k in keys), key=lambda r: (abs(r - pitch), r))
        if abs(root - pitch) > 4:
            raise ValueError(f"Pitch {pitch} outside {instrument} coverage")
        at_pitch = [k for k in keys if k.root == root]
        # VSCO layers vary by instrument, articulation and even by pitch.
        # Soft and projected tones are the two levels needed for this room.
        layers = sorted({k.layer for k in at_pitch})
        layer = layers[-1 if strong else 0]
        if strong and articulation == "short" and len(layers) > 2:
            layer = layers[1]
        return sorted(k for k in at_pitch if k.layer == layer)

    following = {}
    breaths = []
    for n in reversed(notes):
        part = n["part"]
        p = settings[part]
        stroke = n.get("stroke")
        pitch = n["pitch"]
        velocity = n["velocity"]
        ornament = stroke in ("grace", "trill")
        linked = stroke == "slur" or ornament
        next_note = following.get(part)
        connects = (
            next_note is not None
            and abs(n["startSec"] + n["durSec"] - next_note["startSec"]) < 0.002
            and next_note.get("stroke") in ("slur", "trill", "grace")
        )
        following[part] = n

        def choose(articulation):
            takes = variants(
                n["instrument"], pitch, articulation, velocity >= 73 and not ornament
            )
            key = takes[0]
            count = repeats[key]
            repeats[key] += 1
            return takes[count % len(takes)]

        sustain = choose("vibrato" if n["durSec"] >= 0.76 else "sustain")
        # A low flute sustain reaches below the coverage of the short samples.
        attack = (
            None
            if linked or (n["instrument"] == "Flute" and pitch < 65)
            else choose("short")
        )
        gain = 10 ** (p.get("balanceDb", 0) / 20) * (velocity / 90) ** 1.36
        if ornament:
            gain *= 0.89
        breaths.append(Breath(n, attack, sustain, gain, p.get("pan", 0), connects))
    return reversed(breaths)


def voice(breath: Breath, paths):
    """Build the tongue, sustained air, swell and release from recorded tones."""
    n = breath.note
    d = n["durSec"]
    pitch = n["pitch"]
    rng = np.random.default_rng(crc32(n["id"].encode()))
    drift = rng.uniform(-1.7, 1.7)
    linked = breath.attack is None
    # Short crossfades through fingering changes, a little space to
    # articulate between phrases. Every cut starts at its exact score time.
    rise = min(0.026 if linked else 0.043, d * 0.23)
    if breath.connects:
        hold, tail = d, 0.026
    elif n.get("stroke") == "staccato":
        hold, tail = d * 0.47, 0.075
    else:
        hold, tail = d - min(0.104, d * 0.19), min(0.14, d * 0.24)
    length = round(RATE * (hold + tail))
    # Reserve enough body after any slow lead-in to keep the end of the
    # breath exactly on the slur crossfade or rest.
    t = np.arange(length + round(RATE * 0.05)) / RATE
    offset = rng.uniform(0.09, 0.36) if linked else rng.uniform(0.0, 0.052)
    body = sample(paths, breath.sustain, pitch, len(t), drift, offset)
    body /= vol(body[: round(d * RATE)])
    env = np.sin(np.minimum(1, t / rise) * np.pi / 2)
    if d > 0.34:
        env *= np.interp(
            t / d, [0, 0.22, 0.47, 0.83, 1], [0.83, 0.99, 1.07, 0.93, 0.84]
        )
    wave = body * env[:, None]
    if breath.attack:
        tongue = sample(paths, breath.attack, pitch, len(t), drift, 0.013)
        tongue /= vol(tongue[: round(RATE * 0.14)])
        onset = np.minimum(1, t / 0.009) * np.exp(-np.maximum(t - 0.034, 0) / 0.035)
        wave += (0.50 * onset[:, None]) * tongue
    wave = tighten(wave, d)[:length]
    release = np.cos(np.clip((t[:length] - hold) / tail, 0, 1) * np.pi / 2)
    wave *= (release if breath.connects else release**2)[:, None]
    wave = 0.72 * wave + 0.28 * wave.mean(axis=1, keepdims=True)
    wave *= np.sqrt(np.array([1 - breath.pan, 1 + breath.pan]))
    return (wave * breath.gain * rng.uniform(0.97, 1.03)).astype("float32")
