"""Fetch verified Salamander Grand Piano V3 samples from a pinned Git tree.

The adjacent manifest uses the SFZ's region pitch centers, retuned values,
and per-layer CC98 offset values. Its SHA-1 values are Git blob IDs.
"""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import json
from pathlib import Path
from urllib.parse import quote

if __package__:
    from .sample_cache import cache_dir as library_cache, ensure_blob
else:
    from sample_cache import cache_dir as library_cache, ensure_blob


_RAW_URL = "https://raw.githubusercontent.com/sfzinstruments/SalamanderGrandPiano"
_MANIFEST = Path(__file__).with_suffix(".json")
_MAX_WORKERS = 6


@dataclass(frozen=True)
class Sample:
    """Cached FLAC, signed retune adjustment, and CC98 offset in source frames."""

    path: Path
    cents: int
    offset: int


def _ensure_sample(sample: Sample, expected_sha1: str, revision: str) -> Sample:
    url = f"{_RAW_URL}/{revision}/Samples/{quote(sample.path.name)}"
    ensure_blob(sample.path, expected_sha1, url)
    return sample


def fetch_samples(keys: set[tuple[int, int]]) -> dict[tuple[int, int], Sample]:
    """Return verified cached samples for the requested (root MIDI, layer) pairs.

    Root MIDI runs from 21 to 108 in steps of 3, and layers run from 1 to 16.
    Unsupported pairs raise ValueError. Missing or corrupt FLACs are fetched
    on demand. Offsets are the full CC98 modulation depths from the SFZ,
    whose default controller position applies zero offset.
    """
    if not keys:
        return {}

    manifest = json.loads(_MANIFEST.read_text(encoding="utf-8"))
    revision = manifest["revision"]
    cache_dir = library_cache("salamander", revision)
    requests = {}
    for key in sorted(keys):
        root_midi, layer = key
        try:
            root = manifest["roots"][str(root_midi)]
            entry = root["layers"][str(layer)]
        except KeyError:
            raise ValueError(f"Unsupported Salamander sample key {key!r}") from None
        path = cache_dir / f"{root['note']}v{layer}.flac"
        requests[key] = Sample(path, root["cents"], entry["offset"]), entry["blob_sha1"]

    cache_dir.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=_MAX_WORKERS) as pool:
        futures = {
            key: pool.submit(_ensure_sample, sample, expected_sha1, revision)
            for key, (sample, expected_sha1) in requests.items()
        }
        return {key: future.result() for key, future in futures.items()}
