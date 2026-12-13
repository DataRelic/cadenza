"""The shared concert room, peak control and seekable master encoder."""

from pathlib import Path
import subprocess

import numpy as np
from scipy import ndimage, signal

RATE = 48_000


def room(dry: np.ndarray, amount: float) -> np.ndarray:
    """Small hall with early reflections and a darker, diffuse late field."""
    rng = np.random.default_rng(846)
    t = np.arange(round(RATE * 2.8)) / RATE
    wet = np.empty_like(dry)
    for channel in range(2):
        noise = rng.standard_normal(len(t))
        decay = np.exp(-6.91 * t / 2.3) * np.clip((t - 0.026) / 0.035, 0, 1)
        impulse = signal.sosfilt(
            signal.butter(2, [120, 4500], fs=RATE, btype="bandpass", output="sos"),
            noise * decay,
        )
        impulse *= 0.235 / np.linalg.norm(impulse)
        for delay, volume in [(0.017, 0.085), (0.024, -0.051), (0.041, 0.039)]:
            impulse[round((delay + 0.003 * channel) * RATE)] += volume
        source = dry[:, channel] * 0.68 + dry[:, 1 - channel] * 0.32
        wet[:, channel] = signal.oaconvolve(source, impulse.astype("float32"))[
            : len(dry)
        ]
    mix = dry + amount * wet
    mix = signal.sosfilt(
        signal.butter(2, 32, fs=RATE, btype="highpass", output="sos"), mix, axis=0
    ).astype("float32")
    fade = min(RATE, len(mix))
    mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
    return mix * (0.83 / np.max(np.abs(mix)))


def master(audio: np.ndarray, gain_db: float) -> np.ndarray:
    """Match listening levels while preserving the attack and the stereo image."""
    if not gain_db:
        return audio
    gain = 10 ** (gain_db / 20)
    # One linked gain per 10 ms block. Look ahead and hold beyond the
    # smoothing kernel so a single loud chord can never clip either channel.
    block = RATE // 100
    starts = np.arange(0, len(audio), block)
    peaks = np.maximum.reduceat(np.max(np.abs(audio), axis=1), starts)
    limits = 0.83 / np.maximum(peaks, 0.83 / gain)
    guard = ndimage.minimum_filter1d(limits, size=21)
    levels = ndimage.gaussian_filter1d(guard, sigma=2.5, radius=9)
    curve = np.interp(np.arange(len(audio)), starts, levels)
    audio *= curve.astype("float32")[:, None]
    return audio


def encode(audio: np.ndarray, output: Path, tags: dict[str, str], credit: str) -> None:
    temp = output.with_suffix(".tmp.mp3")
    try:
        # A seekable file lets LAME write encoder delay and end padding to Xing.
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-f",
                "f32le",
                "-ar",
                str(RATE),
                "-ac",
                "2",
                "-i",
                "pipe:0",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "224k",
                "-write_xing",
                "1",
                "-metadata",
                "artist=Cadenza",
                *[
                    arg
                    for key, value in tags.items()
                    for arg in ("-metadata", f"{key}={value}")
                ],
                "-metadata",
                "comment=" + credit,
                "-y",
                str(temp),
            ],
            input=audio.astype("<f4", copy=False).tobytes(),
            check=True,
        )
        temp.replace(output)
    finally:
        temp.unlink(missing_ok=True)
