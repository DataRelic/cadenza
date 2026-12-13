"""Index and cache Cadenza's VSCO 2 CE strings and woodwinds."""

from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import json
from pathlib import Path
import re
from urllib.parse import quote
from urllib.request import urlopen

if __package__:
    from .sample_cache import cache_dir, ensure_blob
else:
    from sample_cache import cache_dir, ensure_blob

REPO = "sgossner/VSCO-2-CE"
REVISION = "440300901dfe9275fd84e0b7763af1f8443ae62e"
INDEX = Path(__file__).with_suffix(".json")
NOTE_NAMES = "C C# D D# E F F# G G# A A# B".split()


@dataclass(frozen=True, order=True)
class Key:
    instrument: str
    articulation: str
    root: int
    layer: int
    take: int

    @property
    def long(self) -> bool:
        return self.articulation != "short"


def mapping(path: str) -> Key | None:
    # Unlike the rest of the library, the LLVln Arco files name middle C
    # C4. Their two dynamics use p and f instead of numbered layers.
    solo = re.fullmatch(
        r"Strings/Solo Violin/Arco Vib/LLVln_ArcoVib_([A-G]#?)(\d)_([pf])\.wav", path
    )
    if solo:
        note, octave, dynamic = solo.groups()
        root = 12 * (int(octave) + 1) + NOTE_NAMES.index(note)
        return Key("Solo Violin", "vibrato", root, 1 if dynamic == "p" else 2, 1)

    wind = re.fullmatch(
        r"Woodwinds/(Flute|Oboe)/(susNV|susvib|stac|Sus|Vib|Stacc)/[^/]*?_"
        r"([A-G]#?)(\d)_v(\d)(?:_(?:rr)?(\d))?(?:_Main)?\.wav",
        path,
    )
    if wind:
        instrument, stroke, note, octave, layer, take = wind.groups()
        articulation = {
            "susNV": "sustain",
            "Sus": "sustain",
            "susvib": "vibrato",
            "Vib": "vibrato",
            "stac": "short",
            "Stacc": "short",
        }[stroke]
        root = 12 * (int(octave) + 2) + NOTE_NAMES.index(note)
        return Key(instrument, articulation, root, int(layer), int(take or 1))

    match = re.fullmatch(
        r"Strings/(Violin Section|Viola Section|Cello Section|Solo Violin)/(spic|susvib)/.*_([A-G]#?)(\d)_v(\d)(?:_rr(\d)|_1)?\.wav",
        path,
        re.I,
    )
    if not match:
        return None
    instrument, stroke, note, octave, layer, take = match.groups()
    # VSCO's octave numbers put middle C at C3. Cello sustains use v1/v3.
    root = 12 * (int(octave) + 2) + NOTE_NAMES.index(note)
    return Key(
        instrument.removesuffix(" Section"),
        "vibrato" if stroke.lower() == "susvib" else "short",
        root,
        min(int(layer), 2),
        int(take or 1),
    )


def index(document):
    if document["sha"] != REVISION or document["truncated"]:
        raise ValueError("Unexpected VSCO tree")
    return {
        entry["path"]: entry["sha"]
        for entry in document["tree"]
        if mapping(entry["path"])
    }


def library():
    files = json.loads(INDEX.read_text())
    samples = {mapping(name): (name, sha) for name, sha in files.items()}
    if None in samples or len(samples) != len(files):
        raise ValueError("Invalid VSCO mapping")
    return samples


def fetch(keys: set[Key], samples: dict[Key, tuple[str, str]]) -> dict[Key, Path]:
    base = cache_dir("vsco-2-ce", REVISION)

    def get(key):
        name, sha = samples[key]
        return key, ensure_blob(
            base / name,
            sha,
            f"https://raw.githubusercontent.com/{REPO}/{REVISION}/{quote(name)}",
        )

    with ThreadPoolExecutor(max_workers=6) as pool:
        return dict(pool.map(get, sorted(keys)))


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument(
        "--write", action="store_true", help="Replace the checked-in sample index"
    )
    args = parser.parse_args()
    with urlopen(
        f"https://api.github.com/repos/{REPO}/git/trees/{REVISION}?recursive=1",
        timeout=30,
    ) as response:
        files = index(json.load(response))
    if args.write:
        INDEX.write_text(json.dumps(files, indent=2, sort_keys=True) + "\n")
    elif files != json.loads(INDEX.read_text()):
        raise SystemExit("Local VSCO index differs from the upstream tree")
    print(f"Verified {len(library())} ensemble samples at {REVISION}")
