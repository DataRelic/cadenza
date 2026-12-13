"""VSCO 2 CE additions for orchestral desks. Share the chamber cache and pin."""

from argparse import ArgumentParser
import json
from pathlib import Path
import re
from urllib.request import urlopen

if __package__:
    from . import vsco_sources as vsco
else:
    import vsco_sources as vsco

Key = vsco.Key
INDEX = Path(__file__).with_suffix(".json")
# Directory names and articulation names vary between recording sessions.
PATCHES = {
    "Strings/Cello Section/pizzT": ("Cello", "pluck"),
    "Strings/Violin Section/Pizz": ("Violin", "pluck"),
    "Strings/Viola Section/pizz": ("Viola", "pluck"),
    "Strings/Solo Contrabass/Pizz": ("Double bass", "pluck"),
    "Strings/Solo Contrabass/Spic": ("Double bass", "short"),
    "Strings/Solo Contrabass/SusNV": ("Double bass", "sustain"),
    "Woodwinds/Bassoon/sus": ("Bassoon", "sustain"),
    "Woodwinds/Bassoon/stac": ("Bassoon", "short"),
    "Woodwinds/Clarinet/susLong": ("Clarinet", "sustain"),
    "Woodwinds/Clarinet/stac": ("Clarinet", "short"),
    "Woodwinds/Piccolo/Stac": ("Piccolo", "short"),
    "Woodwinds/Piccolo/Sus": ("Piccolo", "sustain"),
    "Brass/F Horn/mute": ("Horn", "mute"),
    "Brass/F Horn/sus": ("Horn", "sustain"),
    "Brass/F Horn/stac": ("Horn", "short"),
    "Brass/Trumpet/sus": ("Trumpet", "sustain"),
    "Brass/Trumpet/stac": ("Trumpet", "short"),
    "Brass/Tenor Trombone/sus": ("Trombone", "sustain"),
    "Brass/Tenor Trombone/stac": ("Trombone", "short"),
    "Brass/Tuba/sus": ("Tuba", "sustain"),
    "Brass/Tuba/stac": ("Tuba", "short"),
}


def mapping(path):
    directory, _, name = path.rpartition("/")
    if directory in PATCHES and name.endswith(".wav"):
        inst, stroke = PATCHES[directory]
        pitch = re.search(r"_([A-G]#?)([0-7])_", name)
        if not pitch:
            raise ValueError(f"No pitch in {path}")
        root = 12 * (int(pitch[2]) + 2) + vsco.NOTE_NAMES.index(pitch[1])
        layer = re.search(r"_v(\d+)", name)
        take = re.search(r"_rr?(\d+)", name, re.I)
        return Key(
            inst,
            stroke,
            root,
            int(layer[1]) if layer else 1,
            int(take[1]) if take else 1,
        )
    # The two lowest kettles cover the notes used here, F#2 and B2.
    # These are drum numbers in the filenames, not pitch names.
    drum = re.fullmatch(
        r"Percussion/Timpani/(?:Rolls/)?Timpani([12])_(Roll|Hit)_v(\d)_rr(\d)_Sum.wav",
        path,
    )
    if drum:
        return Key(
            "Timpani",
            drum[2].lower(),
            42 if drum[1] == "1" else 47,
            int(drum[3]),
            int(drum[4]),
        )
    big = re.fullmatch(r"Percussion/BDrumNewhit_v(\d)_rr(\d)_Sum.wav", path)
    if big:
        return Key("Bass drum", "hit", 36, int(big[1]), int(big[2]))
    clash = re.fullmatch(r"Percussion/cymbal-crash1_(pp|mp|mf|ff)_rr(\d)\.wav", path)
    if clash:
        return Key(
            "Cymbals",
            "hit",
            49,
            ("pp", "mp", "mf", "ff").index(clash[1]) + 1,
            int(clash[2]),
        )
    return None


def index(tree):
    if tree["sha"] != vsco.REVISION or tree["truncated"]:
        raise ValueError("Unexpected VSCO tree")
    return {
        entry["path"]: entry["sha"] for entry in tree["tree"] if mapping(entry["path"])
    }


def library():
    files = json.loads(INDEX.read_text())
    extra = {mapping(name): (name, sha) for name, sha in files.items()}
    chamber = vsco.library()
    if None in extra or len(extra) != len(files) or extra.keys() & chamber.keys():
        raise ValueError("Invalid orchestral patch map")
    return chamber | extra


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument(
        "--write", action="store_true", help="Replace the additional sample index"
    )
    args = parser.parse_args()
    with urlopen(
        f"https://api.github.com/repos/{vsco.REPO}/git/trees/{vsco.REVISION}?recursive=1",
        timeout=30,
    ) as response:
        files = index(json.load(response))
    if args.write:
        INDEX.write_text(json.dumps(files, indent=2, sort_keys=True) + "\n")
    elif files != json.loads(INDEX.read_text()):
        raise SystemExit("Local orchestral index differs from the upstream tree")
    print(
        f"Verified {len(files)} additional samples at {vsco.REVISION} · {len(library())} available"
    )
