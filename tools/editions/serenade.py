# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["lilypond==2.25.12", "mido==1.3.3"]
# ///
"""Transcribe the four individual parts of Mutopia 2230, first movement."""

from ensemble_parts import Edition, transcribe

SERENADE = Edition(
    slug="eine-kleine-nachtmusik",
    title="Eine kleine Nachtmusik · I. Allegro",
    composer="Wolfgang Amadeus Mozart",
    rights="Public domain. Breitkopf & Härtel, 1883. Mike Blackstock, Mutopia 2230. MusicXML transcription for Cadenza.",
    mutopia=2230,
    source="MozartWA/KV525/MozartWA-KV525/MozartWA-KV525-lys.zip",
    sha256="911a4a0909174b6bae6068d3f4d2cb73e615f24f5d46ca2663336f2049bf4b24",
    bars=137,
    heads=2968,
    fifths=1,
    tempo=132,
    parts=(
        ("violin1", "Violin I", "G", 830),
        ("violin2", "Violin II", "G", 761),
        ("viola", "Viola", "C", 766),
        ("cello", "Cello", "F", 598),
    ),
    repeats=((1, 55), (56, 137)),
)


def prepare(z, _temp):
    staves = []
    for name, *_ in SERENADE.parts:
        raw = z.read(f"MozartWA-KV525-lys/01_allegro/{name}.ily").decode()
        raw = (
            raw.replace(r"\roundF", r"\f")
            .replace(r"\mbreak", "")
            .replace(r"\mpageBreak", "")
        )
        assert raw.count(r"\repeat volta 2") == len(SERENADE.repeats)
        staves.append(
            r'\new Staff = "' + name + r'" { \key g \major \time 4/4 ' + raw + "}"
        )
    return "", staves


def trill_steps(doc):
    for m in doc.findall("part/measure"):
        i = int(m.attrib["number"])
        # Supply the upper auxiliary for the listener's realization. The local
        # dominant raises C and the diminished harmony in bar 68 flattens B.
        for n in m.findall("note"):
            trill = n.find("notations/ornaments/trill-mark")
            if trill is not None:
                letter = n.findtext("pitch/step")
                upper = {"C": 2, "D": 4, "E": 6, "F": 7, "G": 9, "A": 11, "B": 12}[
                    letter
                ]
                if 28 <= i <= 55 and letter == "B":
                    upper += 1
                if i == 68 and letter == "A":
                    upper -= 1
                lower = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[
                    letter
                ]
                steps = upper - lower - int(n.findtext("pitch/alter", "0"))
                assert steps in (1, 2)
                trill.set("trill-step", "half" if steps == 1 else "whole")


if __name__ == "__main__":
    transcribe(SERENADE, prepare, trill_steps)
