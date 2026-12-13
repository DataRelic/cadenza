# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "soundfile==0.13.1"]
# ///
"""Render all four players in one room, on one sample clock."""

import json
from pathlib import Path
import sys

import numpy as np
from scipy import signal

from mix import RATE, encode, master, room
from sampler import analyze
import strings
import woodwinds
from vsco_sources import fetch, library


def arrange(notes, parts):
    sources = library()
    settings = {p["id"]: p for p in parts}
    players = []
    for family, renderer in [("strings", strings), ("woodwind", woodwinds)]:
        events = [n for n in notes if n["family"] == family]
        if events:
            players.extend(renderer.arrange(events, settings, sources))
    if len(players) != len(notes):
        raise ValueError("An ensemble part has no renderer")
    keys = {k for player in players for k in (player.attack, player.sustain) if k}
    print(
        f"Preparing {len(keys)} VSCO samples for {len(players)} ensemble attacks",
        flush=True,
    )
    return sorted(players, key=lambda p: p.note["startSec"]), fetch(keys, sources)


def voice(player, paths):
    if isinstance(player, woodwinds.Breath):
        return woodwinds.voice(player, paths)
    return strings.voice(player, paths)


def render(data, settings):
    players, paths = arrange(data["notes"], settings["parts"])
    dry = np.zeros((round(RATE * data["durationSec"]), 2), dtype="float32")
    for p in settings["parts"]:
        stem = np.zeros_like(dry)
        for player in players:
            if player.note["part"] != p["id"]:
                continue
            i = round(RATE * player.note["startSec"])
            wave = voice(player, paths)
            stem[i : i + len(wave)] += wave
        dry += stem
        print(
            p["staves"][0]["name"], "peak", round(float(abs(stem).max()), 3), flush=True
        )
    analyze.cache_clear()
    mix = room(dry, settings["room"])
    # Take the edge off the bright high strings, retaining the bow transient.
    warm = signal.sosfilt(
        signal.butter(1, 2450, fs=RATE, btype="lowpass", output="sos"), mix, axis=0
    )
    return master((0.84 * mix + 0.16 * warm).astype("float32"), settings["gainDb"])


if __name__ == "__main__":
    data = json.loads(Path(sys.argv[1]).read_text())
    encode(
        render(data, json.loads(sys.argv[4])),
        Path(sys.argv[2]),
        json.loads(sys.argv[3]),
        "Performed with VSCO 2 Community Edition, CC0. Sam Gossner and Simon Dalzell, edited by Elan Hickler. https://versilian-studios.com/vsco-community/",
    )
