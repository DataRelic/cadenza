# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "soundfile==0.13.1"]
# ///
"""Measure the attacks in the actual delivery file, including encoder timing."""

import json
from pathlib import Path
import subprocess

import numpy as np
from scipy import fft, ndimage, signal

from mix import RATE
from piano import fetch_samples, key, load
import ensemble
import orchestra


def attack_lag(sample, window, center):
    """GCC-PHAT over the stereo attack, with a -60 dB noise floor.

    On dense chords a loud neighbour or an octave can dominate raw correlation.
    Compare phase across the spectrum, tapering the two cuts to avoid artificial
    transients. Include the early decay even on grace notes.
    """
    width = round(RATE * 0.12)
    reference = sample[:width].copy()
    if len(reference) < width:
        reference = np.pad(reference, ((0, width - len(reference)), (0, 0)))
    fade = signal.windows.tukey(width, alpha=0.55)[width // 2 :]
    reference[-len(fade) :] *= fade[:, None]
    target = window * signal.windows.tukey(len(window), alpha=0.42)[:, None].astype(
        "float32"
    )
    bins = fft.next_fast_len(len(window) + width)

    def normalized(wave):
        spectrum = fft.rfft(wave, n=bins, axis=0)
        amplitude = np.abs(spectrum)
        return spectrum / np.maximum(amplitude, max(1e-8, amplitude.max() * 0.001))

    cross = normalized(target) * np.conj(normalized(reference))
    match = fft.irfft(cross.sum(axis=1), n=bins)[: len(window) - width + 1]
    assert match.max() > 0, "No attack"
    return abs(np.argmax(match) - center) / RATE


def references(piece, notes):
    if piece.get("presentation") in ("ensemble", "orchestra"):
        renderer = orchestra if piece["presentation"] == "orchestra" else ensemble
        players, paths = renderer.arrange(notes, piece["parts"])
        # Compare the dry concert at each distinct attack. In a rapid trill
        # several players and their releases share the same 120 ms window.
        # Cross-correlating one quiet inner note can lock onto a neighbour.
        dry = np.zeros((round(RATE * (notes[-1]["startSec"] + 1)), 2), dtype="float32")
        onsets = {}
        rises = []
        for player in players:
            i = round(RATE * player.note["startSec"])
            wave = renderer.voice(player, paths)[: len(dry) - i]
            if renderer is orchestra or player.note["family"] == "woodwind":
                # Check the player in isolation too. A perfectly aligned
                # cello can hide a late or even missing flute in the mix.
                length = round(RATE * min(0.185, player.note["durSec"]))
                probe = wave[:length].mean(axis=1)
                power = ndimage.uniform_filter1d(probe**2, round(0.005 * RATE))
                assert power.max() > 1e-8, f"Silent sample {player.note['id']}"
                rise = int(np.argmax(power > 0.04 * power.max())) / RATE
                assert rise < 1 / 60, f"Late sample {player.note['id']} ({rise:.5f} s)"
                rises.append(rise)
            dry[i : i + len(wave)] += wave
            onsets.setdefault(i, player.note)
        if renderer is orchestra:
            orchestra.prepare.cache_clear()
        if rises:
            print(
                f"{len(rises)} isolated attacks · slowest rise {1000 * max(rises):.2f} ms"
            )
        for i, note in onsets.items():
            yield note, dry[i : i + round(RATE * 0.12)]
        return
    samples = fetch_samples({key(note) for note in notes})
    for note in notes:
        root, layer = key(note)
        yield note, load(samples[root, layer], note["pitch"] - root, 1)


def verify_credits(entry):
    """Check attribution in the delivered file, independently of the player."""
    tags = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format_tags",
                "-of",
                "json",
                "dist" + entry["audio"],
            ]
        )
    )["format"]["tags"]
    assert "DataRelic" in tags["copyright"]
    assert "https://creativecommons.org/licenses/by/4.0/" in tags["copyright"]
    piece = entry["piece"]
    if piece.get("presentation", "piano") == "piano":
        required = (
            "Alexander Holm",
            "kinwie",
            "https://creativecommons.org/licenses/by/3.0/",
        )
    else:
        required = ("VSCO 2 Community Edition", "CC0")
    for value in required:
        assert value in tags["comment"], f"Missing sample credit for {entry['slug']}"
    credit = piece["credit"]
    if credit.get("changes"):
        for field in ("edition", "source", "licenseUrl", "changes"):
            assert credit[field] in tags["description"], f"Missing edition {field}"


def verify(entry):
    verify_credits(entry)
    data = json.loads(Path("dist" + entry["events"]).read_text())
    decoded = subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            "dist" + entry["audio"],
            "-f",
            "f32le",
            "pipe:1",
        ]
    )
    audio = np.frombuffer(decoded, dtype="<f4").reshape(-1, 2)
    assert abs(len(audio) - RATE * data["durationSec"]) <= 1, "Duration mismatch"
    assert 0.1 < np.max(np.abs(audio)) < 1, "Silent or clipping"
    assert np.max(np.abs(audio[-RATE // 8 :])) < 0.01, "Truncated release"
    lags = []
    for note, sample in references(entry["piece"], data["notes"]):
        start = round(RATE * note["startSec"])
        radius = round(RATE * 0.04)
        width = round(RATE * 0.12)
        window = audio[max(0, start - radius) : start + width + radius]
        lag = attack_lag(sample, window, min(start, radius))
        assert lag < 1 / 60, f"{note['id']} outside one frame ({lag:.5f} s)"
        lags.append(1000 * lag)
    print(
        f"{entry['slug']} · {len(data['notes'])} attacks · {len(lags)} comparisons · worst alignment offset {max(lags):.2f} ms"
    )


for item in json.loads(Path("dist/catalog.json").read_text()):
    verify(item)
