# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["lilypond==2.25.12", "mido==1.3.3"]
# ///
"""One-time, reproducible transcription of the three named Mutopia editions.

Run from the repo root. Only digest-verified LilyPond input is evaluated.
The shipped MusicXML is independent of LilyPond, mido and network access.
"""

import argparse
from collections import defaultdict
import csv
from dataclasses import dataclass, field
from fractions import Fraction as F
import hashlib
from itertools import groupby
import json
from pathlib import Path
import subprocess
import tempfile
from urllib.request import urlopen
import xml.etree.ElementTree as ET

import lilypond
import mido

HERE = Path(__file__).resolve().parent
SOURCES = json.loads((HERE / "sources.json").read_text())
DIVISIONS = 48
TYPES = {1: "whole", 2: "half", 4: "quarter", 8: "eighth", 16: "16th", 32: "32nd"}


def tag(parent, kind, value=None, **attrs):
    node = ET.SubElement(parent, kind, {k: str(v) for k, v in attrs.items()})
    if value is not None:
        node.text = str(value)
    return node


def ticks(whole_notes):
    count = whole_notes * 4 * DIVISIONS
    assert count.denominator == 1, whole_notes
    return int(count)


@dataclass
class Chord:
    t: F
    length: F
    ratio: F
    staff: int
    hand: int
    source: int
    kind: str
    heads: list = field(default_factory=list)
    flags: list = field(default_factory=list)
    starts: set = field(default_factory=set)
    stops: set = field(default_factory=set)
    beams: dict = field(default_factory=dict)
    tuplets: list = field(default_factory=list)
    slurs: list = field(default_factory=list)
    accidentals: dict = field(default_factory=dict)

    @property
    def end(self):
        return self.t + (self.length if self.kind != "grace" else 0)

    @property
    def written(self):
        if self.kind == "grace":
            return F(1, 8)
        return self.length / self.ratio

    @property
    def pitch(self):
        return sum(p[-1] for p in self.heads) / len(self.heads) if self.heads else 60


def source_bytes(meta, cache):
    name = meta["source"]
    path = cache / Path(name).name
    if not path.exists():
        with urlopen(
            "https://www.mutopiaproject.org/ftp/" + name, timeout=45
        ) as response:
            raw = response.read()
        if hashlib.sha256(raw).hexdigest() != meta["sha256"]:
            raise ValueError(
                f"{name} has changed at Mutopia. Check this edition before updating."
            )
        path.write_bytes(raw)
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != meta["sha256"]:
        raise ValueError(f"Unverified LilyPond input at {path}")
    return raw


def extract(meta, temp, cache):
    ly = source_bytes(meta, cache).decode()
    assert ly.count(r"\score {") == 1
    ly = ly.replace(r"\score {", '\\include "voice.ily"\n\\score { \\unfoldRepeats ')
    (temp / "voice.ily").write_bytes((HERE / "voice.ily").read_bytes())
    (temp / "edition.ly").write_text(ly)
    subprocess.run(
        [lilypond.executable(), "-dno-print-pages", "--loglevel=ERROR", "edition.ly"],
        cwd=temp,
        check=True,
    )
    by_time = {}
    actions = defaultdict(list)
    with (temp / "events.tsv").open() as f:
        for t, staff, name, voice, kind, *args in csv.reader(f, delimiter="\t"):
            t, voice = F(t), int(voice)
            if kind not in {"note", "rest", "mrest", "grace"}:
                actions[t, voice].append((kind, *args))
                continue
            staff = 1 if staff == meta["upper"] else 2
            hand = 2 if name in meta["left"] else 1 if name in meta["right"] else staff
            duration, ratio = map(F, args[:2])
            if ratio == F(1, 2):
                ratio = F(1)
            key = t, voice, kind
            chord = by_time.setdefault(
                key, Chord(t, duration, ratio, staff, hand, voice, kind)
            )
            if kind == "grace":
                # The grace note and its principal share the same main moment.
                chord.flags = actions.pop((t, voice), [])
            assert chord.length == duration and chord.staff == staff
            if kind in {"note", "grace"}:
                chord.heads.append(tuple(map(int, args[2:])))
    chords = list(by_time.values())
    for c in chords:
        if c.kind == "grace":
            continue
        c.flags = actions[c.t, c.source]
        c.heads.sort(key=lambda pitch: pitch[-1])
        if ("tie",) in c.flags:
            nxt = by_time[c.end, c.source, "note"]
            common = {p[-1] for p in c.heads} & {p[-1] for p in nxt.heads}
            assert common, c
            c.starts.update(common)
            nxt.stops.update(common)
    connect_phrases(chords)
    assert sum(len(c.heads) for c in chords) == meta["notes"]
    check_against_lilypond(temp / "edition.midi", chords, meta["attacks"])
    return chords


def connect_phrases(chords):
    """Track slurs by original voice, even across a staff or a barline."""
    opened = {}
    channels = {}
    dynamics = set()
    for c in chords:
        # A piano dynamic may appear in both parts of the source for MIDI.
        c.flags = [f for f in c.flags if f[0] != "dynamic" or (c.t, f) not in dynamics]
        for kind, *args in c.flags:
            if kind == "dynamic":
                dynamics.add((c.t, (kind, *args)))
            if kind not in {"slur", "phrase"} or not c.heads:
                continue
            voice = c.source, kind
            if args[0] == "-1":
                assert voice not in opened
                # Different staves are written consecutively with backups.
                # Keep their slur numbers distinct even on a shared beat.
                number = channels.setdefault(voice, len(channels) + 1)
                assert number <= 16
                opened[voice] = c, number
            else:
                first, number = opened.pop(voice)
                first.slurs.append(("start", number))
                c.slurs.append(("stop", number))
    assert not opened


def check_against_lilypond(path, chords, expected):
    """The compiler's temporary MIDI is an independent pitch/timing check only."""
    midi = mido.MidiFile(path)
    attacks = set()
    for track in midi.tracks:
        tick = 0
        for event in track:
            tick += event.time
            if event.type == "note_on" and event.velocity:
                attacks.add((F(tick, 4 * midi.ticks_per_beat), event.note))
    written = {
        (c.t, p[-1])
        for c in chords
        if c.kind == "note"
        for p in c.heads
        if p[-1] not in c.stops
    }
    assert not written - attacks, written - attacks
    residual = attacks - written
    for chord in (c for c in chords if c.kind == "grace"):
        for *_, pitch in chord.heads:
            residual.remove(
                next(
                    x
                    for x in residual
                    if x[1] == pitch and 0 < chord.t - x[0] < F(1, 8)
                )
            )
    assert not residual and len(attacks) == expected


def lines(chords):
    """Pack overlapping voices onto separate MusicXML timelines per staff."""
    voices = []
    for c in sorted(chords, key=lambda x: (x.t, x.kind != "grace", x.source)):
        available = [v for v in voices if v[-1].end <= c.t and v[0].hand == c.hand]
        if available:
            line = min(available, key=lambda v: (v[-1].source != c.source, -v[-1].end))
        else:
            line = []
            voices.append(line)
        line.append(c)

    def height(line):
        sounding = [c.pitch for c in line if c.heads]
        return sum(sounding) / len(sounding) if sounding else 100

    return sorted(voices, key=lambda v: -height(v))


def group_notes(line, beat):
    """Beam inside the beat and retain duplet and triplet time ratios."""
    for _, segment in groupby(line, key=lambda c: c.t // beat):
        beat_notes = [c for c in segment if c.kind != "grace"]
        for ratio, group in groupby(beat_notes, key=lambda c: c.ratio):
            ns = list(group)
            if ratio == 1:
                continue
            if len(ns) == 1 and ns[0].length in {F(3, 8), F(3, 16)}:
                ns[0].ratio = F(1)
                continue
            ns[0].tuplets.append("start")
            ns[-1].tuplets.append("stop")
        for level in range(1, 4):
            group = []

            def finish():
                if len(group) > 1:
                    for i, c in enumerate(group):
                        c.beams[level] = (
                            "begin"
                            if not i
                            else "end"
                            if i == len(group) - 1
                            else "continue"
                        )
                elif group and level > 1 and 1 in group[0].beams:
                    c = group[0]
                    c.beams[level] = (
                        "backward hook" if c.beams[1] == "end" else "forward hook"
                    )
                group.clear()

            for c in beat_notes:
                if c.kind != "note" or c.written >= F(1, 2 ** (level + 1)):
                    finish()
                    continue
                if group and group[-1].end != c.t:
                    finish()
                group.append(c)
            finish()


def mark_accidentals(chords, fifths):
    """Derive the printed symbols for one measure of one staff in time order.

    MusicXML alter carries pitch. Verovio needs a separate accidental for ink.
    All voices on a staff share the state of each letter in each octave.
    """
    symbols = {-2: "flat-flat", -1: "flat", 0: "natural", 1: "sharp", 2: "double-sharp"}
    order = "FCGDAEB" if fifths >= 0 else "BEADGCF"
    signature = dict.fromkeys(order[: abs(fifths)], 1 if fifths >= 0 else -1)
    active = {}
    for c in sorted(chords, key=lambda x: (x.t, x.kind != "grace", x.source)):
        for head in c.heads:
            step, alter, octave, midi = head
            letter = "CDEFGAB"[step]
            key = letter, octave
            previous = active.get(key, signature.get(letter, 0))
            if midi in c.stops:
                # A tied pitch carries its inflection across a barline.
                # Clarify the next fresh attack on that line or space.
                if alter != previous:
                    active[key] = None
                continue
            if alter != previous or ("accidental", str(midi)) in c.flags:
                c.accidentals[head] = symbols[alter]
            active[key] = alter


def write_chord(m, c, uid, voice, stem, *, grace=F(1, 8)):
    for kind, *args in c.flags:
        if kind in {"dynamic", "words"}:
            direction = tag(
                m, "direction", placement="below" if c.staff == 1 else "above"
            )
            marking = tag(direction, "direction-type")
            if kind == "dynamic":
                tag(tag(marking, "dynamics"), args[0])
            else:
                tag(marking, "words", args[0], **{"font-style": "italic"})
            tag(direction, "staff", c.staff)
    for index, pitch in enumerate(c.heads or [None]):
        n = tag(m, "note", id=f"n{uid}-{index + 1}")
        if c.kind == "grace":
            tag(n, "grace", slash="yes")
        if index:
            tag(n, "chord")
        if pitch:
            p = tag(n, "pitch")
            tag(p, "step", "CDEFGAB"[pitch[0]])
            if pitch[1]:
                tag(p, "alter", pitch[1])
            tag(p, "octave", pitch[2])
        elif c.kind == "mrest":
            tag(n, "rest", measure="yes")
        else:
            tag(n, "rest")
        if c.kind != "grace":
            tag(n, "duration", ticks(c.length))
        ties = []
        if pitch:
            if pitch[-1] in c.stops:
                ties.append("stop")
            if pitch[-1] in c.starts:
                ties.append("start")
            for action in ties:
                tag(n, "tie", type=action)
        tag(n, "voice", voice)
        if c.kind != "mrest":
            duration = grace if c.kind == "grace" else c.written
            dotted = duration.numerator == 3
            if dotted:
                duration *= F(2, 3)
            assert duration.numerator == 1, duration
            tag(n, "type", TYPES[duration.denominator])
            if dotted:
                tag(n, "dot")
        if pitch in c.accidentals:
            tag(n, "accidental", c.accidentals[pitch])
        if c.ratio != 1 and c.kind != "grace":
            mod = tag(n, "time-modification")
            tag(mod, "actual-notes", c.ratio.denominator)
            tag(mod, "normal-notes", c.ratio.numerator)
        if stem and pitch and c.written < 1:
            tag(n, "stem", stem)
        tag(n, "staff", c.staff)
        if not index:
            for level, state in c.beams.items():
                tag(n, "beam", state, number=level)
        marks = tag(n, "notations")
        for action in ties:
            tag(marks, "tied", type=action)
        if not index:
            for action, number in c.slurs:
                tag(marks, "slur", type=action, number=number)
            for action in c.tuplets:
                tag(marks, "tuplet", type=action)
            for flag, *args in c.flags:
                if flag == "tremolo":
                    tag(
                        tag(marks, "ornaments"),
                        "tremolo",
                        int(args[0]).bit_length() - 3,
                        type="single",
                    )
                elif flag == "mark" and args[0] == "trill":
                    tag(tag(marks, "ornaments"), "trill-mark")
                elif flag == "mark" and args[0] == "fermata":
                    tag(marks, "fermata", type="upright")
                elif flag == "mark" and pitch:
                    tag(tag(marks, "articulations"), args[0])
        if ("roll",) in c.flags:
            tag(marks, "arpeggiate")
        if not len(marks):
            n.remove(marks)


def space(m, gap, voice, staff):
    # Explicit silent durations survive a clef change in another voice on
    # the same beat. Verovio can drop a MusicXML forward in that situation.
    while gap:
        step = next(k for k in TYPES if F(1, k) <= gap)
        n = tag(m, "note", **{"print-object": "no"})
        tag(n, "rest")
        tag(n, "duration", ticks(F(1, step)))
        tag(n, "voice", voice)
        tag(n, "type", TYPES[step])
        tag(n, "staff", staff)
        gap -= F(1, step)


def xml_score(meta, chords):
    doc = ET.Element("score-partwise", version="4.0")
    tag(tag(doc, "work"), "work-title", meta["title"])
    info = tag(doc, "identification")
    tag(info, "creator", meta["composer"], type="composer")
    tag(
        info,
        "rights",
        f"Public domain. Mutopia Project, {meta['editor']}. MusicXML transcription for Cadenza.",
    )
    tag(
        info,
        "source",
        f"https://www.mutopiaproject.org/cgibin/piece-info.cgi?id={meta['mutopia']}",
    )
    tag(tag(tag(doc, "part-list"), "score-part", id="P1"), "part-name", "Piano")
    part = tag(doc, "part", id="P1")
    bar = F(*meta["meter"])
    beat = F(3, 8) if meta["meter"][1] == 8 else F(1, 4)
    fifths = 0
    clefs = ""
    uid = 0
    assert max(c.end for c in chords) == bar * meta["bars"]
    for i in range(meta["bars"]):
        num = str(i + 1)
        m = tag(part, "measure", number=num)
        if num in meta["keys"] or num in meta["clefs"]:
            a = tag(m, "attributes")
            if i == 0:
                tag(a, "divisions", DIVISIONS)
            if num in meta["keys"]:
                sig = tag(a, "key")
                fifths, mode = meta["keys"][num]
                tag(sig, "fifths", fifths)
                tag(sig, "mode", mode)
            if i == 0:
                time = tag(a, "time")
                tag(time, "beats", meta["meter"][0])
                tag(time, "beat-type", meta["meter"][1])
                tag(a, "staves", 2)
            if num in meta["clefs"]:
                for k, sign in enumerate(meta["clefs"][num]):
                    if clefs and sign == clefs[k]:
                        continue
                    clef = tag(a, "clef", number=k + 1)
                    tag(clef, "sign", sign)
                    tag(clef, "line", 2 if sign == "G" else 4)
                clefs = meta["clefs"][num]
        if i == 0:
            direction = tag(m, "direction")
            tag(tag(direction, "direction-type"), "words", "")
            tag(direction, "staff", 1)
            tag(direction, "sound", tempo=meta["tempo"])
        start = bar * i
        end = start + bar
        cursor = start
        for staff in (1, 2):
            events = [c for c in chords if start <= c.t < end and c.staff == staff]
            if any(c.heads for c in events):
                events = [c for c in events if c.kind != "mrest"]
            mark_accidentals(events, fifths)
            voices = lines(events)
            if not voices:
                voices = [[Chord(start, bar, F(1), staff, staff, 0, "mrest")]]
            counts = defaultdict(int)
            # Start a staff with its earliest layer. A first forward before
            # any layer exists can otherwise get lost on an XML import.
            for j, line in sorted(enumerate(voices), key=lambda pair: pair[1][0].t):
                if cursor > start:
                    tag(tag(m, "backup"), "duration", ticks(cursor - start))
                cursor = start
                hand = line[0].hand
                counts[hand] += 1
                voice = (hand - 1) * 4 + counts[hand]
                group_notes(line, beat)
                for c in line:
                    assert cursor <= c.t and c.end <= end
                    if cursor < c.t:
                        space(m, c.t - cursor, voice, staff)
                    uid += 1
                    stem = ("up" if not j else "down") if len(voices) > 1 else None
                    write_chord(m, c, uid, voice, stem)
                    cursor = c.end
                if cursor < end:
                    f = tag(m, "forward")
                    tag(f, "duration", ticks(end - cursor))
                    tag(f, "voice", voice)
                    tag(f, "staff", staff)
                    cursor = end
        if i == meta["bars"] - 1:
            tag(tag(m, "barline", location="right"), "bar-style", "light-heavy")
    ET.indent(doc, space="  ")
    return ET.tostring(doc, encoding="utf-8", xml_declaration=True) + b"\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--write", action="store_true", help="Replace the checked-in converted editions"
    )
    args = parser.parse_args()
    cache = Path.home() / ".cache/cadenza/mutopia"
    cache.mkdir(parents=True, exist_ok=True)
    for meta in SOURCES:
        with tempfile.TemporaryDirectory() as td:
            chords = extract(meta, Path(td), cache)
            encoded = xml_score(meta, chords)
        target = HERE.parent.parent / "pieces" / meta["slug"] / "score.musicxml"
        if args.write:
            target.write_bytes(encoded)
        assert encoded == target.read_bytes(), f"Regeneration differs from {target}"
        print(
            f"{meta['slug']}: {meta['bars']} bars, {meta['notes']} written heads, {meta['attacks']} attacks. {hashlib.sha256(encoded).hexdigest()}"
        )


if __name__ == "__main__":
    main()
