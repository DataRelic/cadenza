"""Reproduce the sample index from the pinned upstream tree without fetching audio."""

from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha1
import json
from pathlib import Path
import re
from urllib.request import urlopen


REPO = "sfzinstruments/SalamanderGrandPiano"
REVISION = "3382bf9496bba2486f5ab0de55a264d1dfc38404"
INDEX = Path(__file__).with_name("piano_sources.json")


def build_index():
    api = f"https://api.github.com/repos/{REPO}/git/trees/{REVISION}?recursive=1"
    with urlopen(api, timeout=30) as response:
        tree = json.load(response)
    if tree["truncated"] or tree["sha"] != REVISION:
        raise ValueError("Incomplete or unexpected Salamander source tree")
    ids = {file["path"]: file["sha"] for file in tree["tree"]}

    def read(name):
        path = f"Data/{name}.txt"
        with urlopen(
            f"https://raw.githubusercontent.com/{REPO}/{REVISION}/{path}", timeout=30
        ) as response:
            data = response.read()
        if sha1(f"blob {len(data)}\0".encode() + data).hexdigest() != ids[path]:
            raise ValueError(f"Incorrect Git blob for {path}")
        return data.decode()

    def offsets(layer):
        definitions = read(f"vel_{layer:02}")
        return layer, dict(re.findall(r"#define \$OFF(\d+) (\d+)", definitions))

    tuning = dict(re.findall(r"#define \$TUNE(\d+) (-?\d+)", read("tune_ret")))
    regions = re.findall(
        r"region_label=(\d+) .*?pitch_keycenter=(\d+) sample=(.*?)\$VEL", read("region")
    )
    with ThreadPoolExecutor(max_workers=4) as pool:
        layers = dict(pool.map(offsets, range(1, 17)))
    roots = {}
    for region, pitch, note in regions:
        samples = {}
        for layer, values in layers.items():
            samples[str(layer)] = {
                "offset": int(values[region]),
                "blob_sha1": ids[f"Samples/{note}v{layer}.flac"],
            }
        roots[pitch] = {"note": note, "cents": int(tuning[region]), "layers": samples}
    if list(map(int, roots)) != list(range(21, 109, 3)):
        raise ValueError("Unexpected root mapping")
    return {"revision": REVISION, "roots": roots}


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument(
        "--write", action="store_true", help="Replace the checked-in sample index"
    )
    args = parser.parse_args()
    result = build_index()
    if args.write:
        INDEX.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    elif result != json.loads(INDEX.read_text(encoding="utf-8")):
        raise SystemExit("Local piano index differs from the upstream tree")
    print(f"Verified 30 pitches × 16 layers at {REVISION}")
