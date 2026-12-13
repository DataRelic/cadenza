# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["lilypond==2.25.12", "mido==1.3.3"]
# ///
"""Transcribe the three violin parts and the cello of Mutopia 2047."""

from fractions import Fraction as F
from ensemble_parts import Edition, transcribe

CANON = Edition(
    slug="canon-in-d",
    title="Canon per 3 Violini e Basso",
    composer="Johann Pachelbel",
    rights=(
        "LilyPond © 2015 Michael Fischer v. Mollard, Mutopia-2015/09/02-2047, "
        "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/. "
        "Adapted for Cadenza as MusicXML with expanded rests and new beaming."
    ),
    mutopia=2047,
    source="PachelbelJ/Canon_per_3_Violini_e_Basso/Canon_per_3_Violini_e_Basso-lys.zip",
    sha256="ff8ff9c026f3596844929a5c1a88ba19318c466be5005978f5acbeea81e16272",
    bars=57,
    heads=1962,
    fifths=2,
    tempo=55,
    parts=(
        ("violin1", "Violin I", "G", 593),
        ("violin2", "Violin II", "G", 577),
        ("violin3", "Violin III", "G", 561),
        ("cello", "Cello", "F", 225),
    ),
    beam=F(1, 4),
)


def prepare(z, temp):
    # LilyPond expands the shared violin line, each player's distinct
    # ending, and the 28 statements of the ground in the bass part.
    voices = ("violin_one", "violin_two", "violin_three", "violoncello")
    for stem in (*voices, "violin_common"):
        (temp / f"{stem}.ily").write_bytes(
            z.read(f"Canon_per_3_Violini_e_Basso-lys/{stem}.ily")
        )
    preamble = "".join(f'\\include "{stem}.ily"\n' for stem in voices)
    staves = [
        f'\\new Staff = "{part[0]}" \\{stem.replace("_", "")}'
        for part, stem in zip(CANON.parts, voices, strict=True)
    ]
    return preamble, staves


if __name__ == "__main__":
    transcribe(CANON, prepare)
