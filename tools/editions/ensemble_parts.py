"""Transcribe independent parts, checking every attack against LilyPond."""

import argparse
import csv
from dataclasses import dataclass
from fractions import Fraction as F
import hashlib
from io import BytesIO
from pathlib import Path
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import lilypond
import mido
from convert import (
    Chord,
    DIVISIONS,
    HERE,
    connect_phrases,
    group_notes,
    mark_accidentals,
    source_bytes,
    tag,
    write_chord,
)


@dataclass(frozen=True)
class Edition:
    slug: str
    title: str
    composer: str
    rights: str
    mutopia: int
    source: str
    sha256: str
    bars: int
    heads: int
    fifths: int
    tempo: int
    # Source ID, printed name, clef and expected untied onsets.
    parts: tuple[tuple[str, str, str, int], ...]
    repeats: tuple[tuple[int, int], ...] = ()
    beam: F = F(1, 2)
    beats: int = 4
    mode: str = "major"

    @property
    def bar_length(self) -> F:
        return F(self.beats, 4)


def compile_parts(temp, edition, prepare):
    cache = Path.home() / ".cache/cadenza/mutopia"
    cache.mkdir(parents=True, exist_ok=True)
    source = {"source": edition.source, "sha256": edition.sha256}
    with ZipFile(BytesIO(source_bytes(source, cache))) as z:
        preamble, staves = prepare(z, temp)
    # MIDI supplies an independent reading of pitches and attacks from
    # the same edition. It never leaves this temporary directory.
    (temp / "voice.ily").write_bytes((HERE / "voice.ily").read_bytes())
    (temp / "score.ly").write_text(
        '\\version "2.25.12"\n\\include "voice.ily"\n'
        + preamble
        + r"\score { \new StaffGroup << "
        + "\n".join(staves)
        + r" >> \layout {} \midi { \tempo 4 = "
        + str(edition.tempo)
        + " } }"
    )
    subprocess.run(
        [lilypond.executable(), "-dno-print-pages", "--loglevel=ERROR", "score.ly"],
        check=True,
        cwd=temp,
    )
    midi = mido.MidiFile(temp / "score.midi")
    with (temp / "events.tsv").open() as f:
        rows = list(csv.reader(f, delimiter="\t"))
    for name, label, sign, expected in edition.parts:
        chords = read_part([row for row in rows if row[1] == name], edition)
        track = next(t for t in midi.tracks if t.name.rstrip(":") == name)
        tick, attacks = 0, set()
        for event in track:
            tick += event.time
            if event.type == "note_on" and event.velocity:
                attacks.add((F(tick, 4 * midi.ticks_per_beat), event.note))
        assert len(attacks) == expected
        for c in chords:
            for *_, pitch in c.heads:
                if c.kind == "grace":
                    # LilyPond sounds these before the main moment.
                    attacks.remove(
                        next(
                            (t, p)
                            for t, p in attacks
                            if p == pitch and 0 < c.t - t < F(1, 8)
                        )
                    )
                elif pitch not in c.stops:
                    attacks.remove((c.t, pitch))
        assert not attacks, attacks
        yield name, label, sign, chords


def read_part(rows, edition):
    chords = []
    bar = edition.bar_length
    # Appoggiatura slurs precede their two notes in the event stream.
    # Normalize this quartet to the usual note-then-mark order.
    for i, row in enumerate(rows):
        if (
            row[4] == "grace"
            and i
            and rows[i - 1][4:] == ["slur", "-1"]
            and rows[i - 1][0] == row[0]
        ):
            start, grace, stop, principal = rows[i - 1 : i + 3]
            assert stop[4:] == ["slur", "1"] and principal[4] == "note"
            rows[i - 1 : i + 3] = [grace, start, principal, stop]
    for time, _, _, voice, kind, *args in rows:
        t = F(time)
        if kind == "mrest":
            # A compressed rest must still turn one measure at a time.
            count = F(args[0]) / bar
            assert t % bar == 0 and count.denominator == 1
            for i in range(int(count)):
                chords.append(Chord(t + i * bar, bar, F(1), 1, 1, int(voice), kind))
        elif kind in {"note", "rest", "grace"}:
            if not chords or chords[-1].t != t or chords[-1].kind != kind:
                chords.append(Chord(t, F(args[0]), F(args[1]), 1, 1, int(voice), kind))
            c = chords[-1]
            assert c.length == F(args[0])
            if kind in {"note", "grace"}:
                c.heads.append(tuple(map(int, args[2:])))
        else:
            assert chords[-1].t == t
            chords[-1].flags.append((kind, *args))
    for i, c in enumerate(chords):
        assert c.end == (chords[i + 1].t if i + 1 < len(chords) else edition.bars * bar)
        c.heads.sort(key=lambda p: p[-1])
        for kind, *args in c.flags:
            if kind not in {"tie", "tie-pitch"}:
                continue
            following = chords[i + 1]
            common = {p[-1] for p in c.heads} & {p[-1] for p in following.heads}
            if kind == "tie-pitch":
                common &= {int(args[0])}
            assert common
            c.starts.update(common)
            following.stops.update(common)
    connect_phrases(chords)
    return chords


def write_part(doc, name, sign, chords, edition):
    part = tag(doc, "part", id=name)
    for i in range(1, edition.bars + 1):
        m = tag(part, "measure", number=i)
        if i == 1:
            a = tag(m, "attributes")
            tag(a, "divisions", DIVISIONS)
            key = tag(a, "key")
            tag(key, "fifths", edition.fifths)
            tag(key, "mode", edition.mode)
            time = tag(a, "time")
            if edition.beats == 4:
                time.set("symbol", "common")
            tag(time, "beats", edition.beats)
            tag(time, "beat-type", 4)
            clef = tag(a, "clef")
            tag(clef, "sign", sign)
            tag(clef, "line", {"G": 2, "C": 3, "F": 4}[sign])
            if name == edition.parts[0][0]:
                tag(m, "sound", tempo=edition.tempo)
        if any(i == start for start, _ in edition.repeats):
            tag(tag(m, "barline", location="left"), "repeat", direction="forward")
        segment = [c for c in chords if c.t // edition.bar_length == i - 1]
        mark_accidentals(segment, edition.fifths)
        group_notes(segment, edition.beam)
        for j, c in enumerate(segment):
            write_chord(m, c, f"{name}-{i}-{j + 1}", 1, None, grace=F(1, 16))
        if any(i == end for _, end in edition.repeats):
            tag(
                tag(m, "barline", location="right"),
                "repeat",
                direction="backward",
                times=2,
            )
        elif i == edition.bars:
            tag(tag(m, "barline", location="right"), "bar-style", "light-heavy")


def transcribe(edition, prepare, edit=None):
    parser = argparse.ArgumentParser(description=edition.title)
    parser.add_argument(
        "--write", action="store_true", help="Replace the checked-in transcription"
    )
    args = parser.parse_args()
    doc = ET.Element("score-partwise", version="4.0")
    tag(tag(doc, "work"), "work-title", edition.title)
    info = tag(doc, "identification")
    tag(info, "creator", edition.composer, type="composer")
    tag(info, "rights", edition.rights)
    tag(
        info,
        "source",
        f"https://www.mutopiaproject.org/cgibin/piece-info.cgi?id={edition.mutopia}",
    )
    parts = tag(doc, "part-list")
    group = tag(parts, "part-group", type="start", number=1)
    tag(group, "group-symbol", "bracket")
    tag(group, "group-barline", "yes")
    for name, label, *_ in edition.parts:
        tag(tag(parts, "score-part", id=name), "part-name", label)
    tag(parts, "part-group", type="stop", number=1)
    with tempfile.TemporaryDirectory() as td:
        for name, _, sign, chords in compile_parts(Path(td), edition, prepare):
            write_part(doc, name, sign, chords, edition)
    if edit:
        edit(doc)
    assert len(doc.findall(".//pitch")) == edition.heads
    ET.indent(doc, space="  ")
    encoded = ET.tostring(doc, encoding="utf-8", xml_declaration=True) + b"\n"
    target = HERE.parent.parent / "pieces" / edition.slug / "score.musicxml"
    if args.write:
        target.write_bytes(encoded)
    assert encoded == target.read_bytes(), f"Regeneration differs from {target}"
    attacks = sum(p[3] for p in edition.parts)
    print(
        f"{edition.bars} bars, {len(edition.parts)} parts, {edition.heads} heads, {attacks} attacks before ornaments and repeats. {hashlib.sha256(encoded).hexdigest()}"
    )
