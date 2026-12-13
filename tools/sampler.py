"""Sample preparation shared by the bow and breath renderers."""

from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import ndimage, signal
import soundfile as sf

from mix import RATE
from vsco_sources import Key


@lru_cache(maxsize=256)
def analyze(k: Key, path: Path):
    """Estimate pitch from seven harmonics and find the start of the recorded sound."""
    src, srate = sf.read(path, always_2d=True, dtype="float32")
    if src.shape[1] == 1:
        src = np.repeat(src, 2, axis=1)
    src = signal.sosfilt(
        signal.butter(
            2,
            65 if k.instrument != "Cello" else 42,
            fs=srate,
            btype="highpass",
            output="sos",
        ),
        src,
        axis=0,
    ).astype("f")
    block = int(srate / 250)
    rms = np.sqrt(
        (src[: len(src) // block * block].reshape(-1, block * 2) ** 2).mean(axis=-1)
    )
    envelope = ndimage.gaussian_filter1d(rms, 1.8)
    if not k.long:
        start = max(
            0,
            np.argmax(envelope >= 0.30 * envelope.max()) * block - round(0.020 * srate),
        )
        cut = src[start : start + round(0.36 * srate)]
    else:
        start = int(np.argmax(envelope > 0.52 * np.percentile(envelope, 85)) * block)
        cut = src[start : start + round(0.84 * srate)]
    f0 = 440 * 2 ** ((k.root - 69) / 12)
    audio = cut.mean(axis=1)
    spectrum = abs(np.fft.rfft(audio * np.hanning(len(audio)), srate * 2))
    cents = np.arange(-45, 46)
    fs = f0 * 2 ** (cents / 1200)
    clarity = sum(
        (h**-0.38) * np.sqrt(spectrum[np.rint(2 * h * fs).astype(int)])
        for h in range(1, 8)
    )
    detune = np.clip(cents[clarity.argmax()], -24, 24) * 0.73
    return src, srate, start, detune


def sample(paths, key, pitch, count, drift, offset=0.0):
    src, srate, start, detune = analyze(key, paths[key])
    speed = srate / RATE * 2 ** ((pitch - key.root + (drift - detune) / 100) / 12)
    start += round(srate * offset)
    t = start + np.arange(count) * speed
    assert not key.long or t[-1] < len(src), (len(src), t[-1], key)
    # Restrict interpolation to the used section of the recording.
    end = min(len(src), int(t[-1]) + 2)
    positions = np.arange(start, end)
    return np.stack(
        [np.interp(t, positions, ch, right=0.0) for ch in src[start:end].T], axis=1
    )


def vol(wave):
    size = round(0.018 * RATE)
    rms = np.sqrt(np.maximum(ndimage.uniform_filter1d((wave**2).mean(axis=1), size), 0))
    return max(1e-8, np.percentile(rms, 87))


def tighten(wave, d):
    """Remove a slow sample lead-in, keeping a soft initial ramp."""
    probe = wave[: round(min(0.24, d) * RATE)].mean(axis=1)
    energy = ndimage.uniform_filter1d(probe**2, round(0.005 * RATE))
    hit = int(np.argmax(energy > 0.04 * energy.max()))
    trim = min(round(0.050 * RATE), max(0, hit - round(0.009 * RATE)))
    if trim:
        wave = wave[trim:]
        rise = round(0.003 * RATE)
        wave[:rise] *= np.sin(np.linspace(0, np.pi / 2, rise))[:, None] ** 2
    return wave
