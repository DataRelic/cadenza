# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["lilypond==2.25.12", "mido==1.3.3"]
# ///
"""Transcribe the four written lines of Bach's BWV 1047, II. Andante."""

from fractions import Fraction as F
from ensemble_parts import Edition, transcribe

ANDANTE = Edition(
    slug="brandenburg-2-andante",
    title="Brandenburg Concerto No. 2 · II. Andante",
    composer="Johann Sebastian Bach",
    rights=(
        "Public domain. Wilhelm Rust, Bach-Gesellschaft, Vol. 19, 1871. "
        "LilyPond by Andy Vaught, Mutopia-2009/06/13-1680. "
        "Adapted for Cadenza with flute on the recorder line and cello on the written bass."
    ),
    mutopia=1680,
    source="BachJS/BWV1047/brandenburg_2/brandenburg_2-lys.zip",
    sha256="196183c49ab01839c36792e27556566e4df472b6ee4d3f368fa535ee5d0bc662",
    bars=65,
    heads=987,
    fifths=-1,
    beats=3,
    mode="minor",
    tempo=63,
    parts=(
        ("flute", "Flute", "G", 205),
        ("oboe", "Oboe", "G", 203),
        ("violin", "Violin", "G", 209),
        ("cello", "Cello", "F", 365),
    ),
    beam=F(1, 4),
)


def prepare(z, _temp):
    notes = z.read("brandenburg_2-lys/notes.ly").decode()
    voices = ("Bflute", "Boboe", "Bviolino", "Bvioloncello")
    # Keep only the middle movement. The source gives the continuo a single
    # line headed Violoncello e Cembalo, without a keyboard realization.
    start = notes.index("Bflute = ")
    end = notes.index("}}", notes.index(r"\pageBreak", notes.index("Bvioloncello = ")))
    preamble = '\\language "english"\n' + notes[start : end + 2] + "\n"
    staves = [
        f'\\new Staff = "{part[0]}" \\{stem}'
        for part, stem in zip(ANDANTE.parts, voices, strict=True)
    ]
    return preamble, staves


def ornaments(doc):
    for note in doc.findall("part/measure/note"):
        grace = note.find("grace")
        if grace is not None:
            # The five appoggiaturas use a small unslashed sixteenth.
            grace.set("slash", "no")
        trill = note.find("notations/ornaments/trill-mark")
        if trill is not None:
            # Upper neighbours follow the one-flat signature. The written
            # accidentals include C#, F#, G#, B natural and E flat.
            semitones = {"C": 2, "D": 2, "E": 1, "F": 2, "G": 2, "A": 1, "B": 1}
            steps = semitones[note.findtext("pitch/step")] - int(
                note.findtext("pitch/alter", "0")
            )
            assert steps in (1, 2)
            trill.set("trill-step", "half" if steps == 1 else "whole")
    assert len(doc.findall(".//trill-mark")) == 32
    assert len(doc.findall(".//fermata")) == 4


if __name__ == "__main__":
    transcribe(ANDANTE, prepare, ornaments)
