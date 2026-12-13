"""Cadenza's listening edition of Grieg Op. 46, IV.

Entered by hand from Peters plate 7188, pp. 22–37 in the scan (IMSLP 521719).
Pitches below are sounding pitches. Every numbered bar contains four beats.
The score writer handles written transpositions, beams and accidentals.
"""

from argparse import ArgumentParser
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

from orchestral_xml import Desk, phrase, shift, write_musicxml

SOURCE = "https://imslp.org/wiki/Special:ReverseLookup/521719"
SCAN = "01d26771a8a192f14ec092ced4d717cec13f26903c6a35559030eaa89d409154"
DEST = Path(__file__).resolve().parents[2] / "pieces/mountain-king/score.musicxml"

DESKS = {
    "piccolo": Desk("Piccolo", octaves=1),
    "flute": Desk("Flutes I & II"),
    "oboe": Desk("Oboes I & II"),
    "clarinet": Desk("Clarinets in A", fifths=-1, steps=-2, semitones=-3),
    "bassoon1": Desk("Bassoon I", "F4"),
    "bassoon2": Desk("Bassoon II", "F4"),
    "horn12": Desk("Horns I & II in E", fifths=0, steps=-5, semitones=-8),
    "horn34": Desk("Horns III & IV in E", fifths=0, steps=-5, semitones=-8),
    "trumpet": Desk("Trumpets in E", fifths=0, steps=2, semitones=4),
    "timpani": Desk("Timpani in B and F-sharp", "F4", 0),
    "tenor": Desk("Tenor trombones", "C4"),
    "bassTbn": Desk("Bass trombone", "F4"),
    "tuba": Desk("Tuba", "F4"),
    "drum": Desk("Bass drum", "G2", 0, drum=36),
    "cymbal": Desk("Cymbals", "G2", 0, drum=49),
    "violin1": Desk("Violins I"),
    "violin2": Desk("Violins II"),
    "viola": Desk("Violas", "C3"),
    "cello": Desk("Cellos", "F4"),
    "bass": Desk("Double basses", "F4", octaves=-1),
}


class Score:
    def __init__(self):
        self.bars = {part: {} for part in DESKS}

    def put(self, part, bar, notes):
        assert bar not in self.bars[part], (part, bar)
        assert sum(n.ticks for n in notes) == 960, (part, bar)
        self.bars[part][bar] = notes

    def unison(self, bar, notes):
        self.put("cello", bar, notes)
        self.put("bass", bar, shift(notes, -1))


# The two four-bar phrases. The octaves, hand-offs, alternate cadences and
# measured repetitions are entered separately in the sections below.
HOME = [
    ("B2 C#3 D3 E3 F#3 D3 F#3", "eeeeeeq"),
    ("E#3 C#3 E#3 E3 C3 E3", "eeqeeq"),
    ("B2 C#3 D3 E3 F#3 D3 F#3 B3", "eeeeeeee"),
    ("A3 F#3 D3 F#3 A3 -", "eeeeqq"),
]
AWAY = [
    ("F#3 G#3 A#3 B3 C#4 A#3 C#4", "eeeeeeq"),
    ("D4 A#3 D4 C#4 A#3 C#4", "eeqeeq"),
    ("F#3 G#3 A#3 B3 C#4 A#3 C#4", "eeeeeeq"),
    ("D4 A#3 D4 C#4 -", "eeqqq"),
]
CADENCE = ("F#3 D3 F#3 B3 B2", "eeeeh")


def tune(j, octave=0, *, away=False, close=False, pluck=False, short=True):
    seq, rhythm = CADENCE if close and j == 3 else (AWAY if away else HOME)[j]
    accents = (1, 4) if j == 1 or (j == 3 and away) else ((1, 5) if j == 3 else (5,))
    return shift(
        phrase(
            seq, rhythm, accents=accents, detached=short, effect="pizz" if pluck else ""
        ),
        octave,
    )


def pluck(seq):
    return phrase(seq, effect="pizz")


def marching_bass(j, away=False):
    if away:
        return "D3 A#3 F#3 C#4" if j % 2 else "F#3 C#4 F#3 C#4"
    return "D3 A3 D3 A3" if j == 3 else "B2 F#3 B2 F#3"


def opening(s):
    # pp. 22–25. The stopped horns hold the fermata alone. Each answer
    # changes the bearer of the tune, keeping the other pair on the march.
    s.put("horn12", 1, phrase("F#3+F#4", "w", effect="stopped", hold=True))
    for bar in (5, 9, 13, 17, 21):
        chord = "C#3+C#4" if bar in (13, 17) else "A2+A3"
        s.put("horn12", bar, phrase("- " + chord, "hh", effect="stopped"))
    for m in range(2, 26):
        j = (m - 2) % 4
        away = 10 <= m <= 17
        melody = (m - 2) % 8 < 4
        low = marching_bass(j, away)
        if melody:
            s.unison(m, tune(j, away=away, pluck=True, short=False))
            bn = phrase(low, detached=True)
        else:
            if m == 24:
                low = "B2 B3 A3 G3"
            if m == 25:
                low = "F#3 E3 D3 C#3"
            s.unison(m, pluck(low))
            bn = tune(j, away=away, close=m == 25)
        s.put("bassoon1", m, bn)
        s.put("bassoon2", m, shift(bn, -1))


def offbeats(first, second=None):
    return phrase(f"- {first} - {second or first}", detached=True)


def turn(root, *, five=False):
    # Chromatic lower neighbours, including the B-sharp below C-sharp.
    low, high = {
        "F#3": ("E#3", "G3"),
        "A3": ("G#3", "B3"),
        "C#3": ("B#2", "D3"),
        "D3": ("C#3", "E3"),
        "F#2": ("E#2", "G2"),
        "A2": ("G#2", "B2"),
        "F#4": ("E#4", "G4"),
        "F#5": ("E#5", "G5"),
    }[root]
    seq = f"{root} {low} {root}"
    if five:
        seq = f"{root} {high} {seq}"
    return phrase(seq, "vvvvv" if five else "sse", accents=(1,), slur=True)


def inner_pair(j, away=False):
    if away:
        return ("A#3+D4", "A#3+C#4") if j % 2 else ("A#3+C#4",) * 2
    if j == 1:
        return ("C#4+E#4", "C4+E4")
    if j == 3:
        return ("A3+D4",) * 2
    if j == 2:
        return ("B3+D4",) * 2
    return ("D4+F#4",) * 2


def inner_strings(s, m, j, away):
    # pp. 25–29. Three notes give way to five on the viola's offbeat.
    r1, r2 = (
        (("D3" if j % 2 else "C#3"), "C#3")
        if away
        else (("A3",) * 2 if j == 3 else ("F#3",) * 2)
    )
    five = (m - 26) % 8 >= 4
    rest = phrase("-")
    s.put("viola", m, rest + turn(r1, five=five) + rest + turn(r2, five=five))
    octaves = (
        ("D3 D4 F#3 F#4" if j % 2 else "F#3 F#4 F#3 F#4")
        if away
        else ("D3 D4 D3 D4" if j == 3 else "B2 B3 B2 B3")
    )
    if m < 42:
        s.unison(m, pluck(octaves))
    else:
        s.put("bass", m, shift(pluck(octaves), -1))
        root = "A2" if j == 3 else "F#2"
        s.put("cello", m, (turn(root) + rest) * 2)


def exchange(s):
    for m in range(26, 50):
        j = (m - 26) % 4
        away = 34 <= m <= 41
        upper = (m - 26) % 8 < 4
        if m <= 45:
            inner_strings(s, m, j, away)
        inner = inner_pair(j, away)
        s.put("horn12", m, offbeats("F#3+F#4"))
        s.put("horn34", m, offbeats(*inner))
        if upper or m >= 46:
            fl = offbeats("F#5")
            if m == 37:
                fl = phrase("- F#5 C#6 F#5", accents=(3,), detached=True)
            s.put("flute", m, fl)
            s.put("clarinet", m, shift(offbeats(*inner), 1))
            if m in (29, 37, 45):
                note = {29: "A4+A5", 37: "C#5", 45: "A4+A5"}[m]
                s.put("oboe", m, phrase("- " + note, "hh", accents=(2,)))
        if upper:
            line = tune(j, 2, away=away, pluck=True, short=False)
            s.put("violin1", m, line)
            s.put("violin2", m, shift(line, -1))
        elif m < 46:
            line = tune(j, 2, away=away)
            if j == 3:
                line = line[:-2] + [replace(line[-2], value="h", dot=False)]
            s.put("oboe", m, line)
            s.put("clarinet", m, shift(line, -1))
            s.put("violin1", m, shift(offbeats(*inner), 1))
            s.put("violin2", m, offbeats("F#4+F#5"))
        if not upper or m >= 42:
            low = marching_bass(j, away)
            if not away:
                low = [
                    "F#2 F#3 F#2 F#3",
                    "F#2 E#3 F#2 E3",
                    "F#2 D3 F#2 D3",
                    "B2 D3 B2 D3",
                ][j]
            lower = ["B1 D3 B1 D3", "B1 C#3 B1 C3", "B1 B2 B1 B2", "D2 A2 D2 A2"][j]
            if away:
                lower = "D2 D3 F#2 C#3" if j % 2 else "F#2 C#3 F#2 C#3"
            if m >= 48:
                low = "- D3 - D3"
                lower = "- B2 - B2"
            s.put("bassoon1", m, phrase(low, detached=True))
            s.put("bassoon2", m, phrase(lower, detached=True))
        if m in (42, 44, 46):
            s.put("timpani", m, phrase("B2 - B2 -"))
        if m >= 46:
            line = tune(j, 2, close=m == 49)
            low = shift(line, -1)
            paired = [
                replace(a, pitches=b.pitches + a.pitches) for a, b in zip(line, low)
            ]
            s.put("oboe", m, paired)
            rest = phrase("-")
            for part, root in [
                ("violin1", "F#5"),
                ("violin2", "F#4"),
                ("viola", "F#3"),
            ]:
                top = part != "viola"
                roll = turn(root, five=True)
                notes = (rest + roll if top else roll + rest) * 2
                if m == 48:
                    notes = (rest if top else roll) + roll * 3
                if m == 49:
                    notes = roll * 4
                s.put(part, m, notes)
            if m < 48:
                s.put("cello", m, (turn("F#2", five=True) + rest) * 2)
                s.put("bass", m, pluck("B1 B2 B1 B2"))
            elif m == 48:
                s.put(
                    "cello",
                    48,
                    turn("F#2", five=True) + phrase("B3 A3 G3", detached=True),
                )
                s.put("bass", 48, pluck("B1") + phrase("B2 A2 G2", detached=True))
            else:
                s.unison(49, phrase("F#3 E3 D3 C#3", detached=True))
        if m >= 48:
            s.put("timpani", m, phrase("B2 B2 B2 B2"))
            s.put(
                "bassTbn",
                m,
                phrase("- B3 A3 G3" if m == 48 else "F#3 E3 D3 C#3", detached=True),
            )
            s.put(
                "tuba",
                m,
                phrase("- B2 A2 G2" if m == 48 else "F#2 E2 D2 C#2", detached=True),
            )


def neighbour(pair, lower):
    """Two sixteenths returning to an eighth, all in one breath."""
    return phrase(f"{pair} {lower} {pair}", "sse", accents=(1,), slur=True)


# The upper wind chords on beats two and four, in sounding pitch. The
# bassoons have one note each. Inner chromatic inflections are written out.
FIGURES = {
    "f": ("D5+F#5", "C#5+E#5"),
    "es": ("C#5+E#5", "B#4+D##5"),
    "e": ("C5+E5", "B4+D#5"),
    "d": ("B4+D5", "A#4+C#5"),
    "a": ("F#5+A5", "E#5+G#5"),
    "c": ("A#5+C#6", "F#5+A#5"),
    "highD": ("A#5+D6", "F#5+A#5"),
    "ds": ("A#5+D#6", "F#5+A#5"),
}
HOME_FIGURES = [("f", "f"), ("es", "e"), ("d", "f"), ("a", "a")]


def winds(s, m, j, away):
    keys = HOME_FIGURES[j]
    if away:
        keys = ("ds" if m in (63, 65) else "highD", "c") if j % 2 else ("c", "c")
    for part in ("flute", "oboe", "clarinet", "bassoon1", "bassoon2", "piccolo"):
        if part == "piccolo" and not away:
            continue
        line = []
        for key in keys:
            a, b = FIGURES[key]
            if away:
                # The flutes hold the upper two chord members while the
                # piccolo breaks away above the two oboes.
                if part == "flute":
                    a, b = "F#6+A#6", "C#6+F#6"
                if part == "clarinet":
                    a, b = "C#5+F#5", "A#4+C#5"
                if part == "bassoon1":
                    a, b = "A#4", "F#4"
                if part == "bassoon2":
                    a, b = "F#4", {"c": "C#4", "highD": "D4", "ds": "D#4"}[key]
                if part == "piccolo":
                    a, b = a.split("+")[1], "A#5"
            elif part.startswith("bassoon"):
                k = 1 if part == "bassoon1" else 0
                a, b = a.split("+")[k], b.split("+")[k]
            figure = neighbour(a, b)
            if (part == "flute" and not away) or part == "piccolo":
                figure = shift(figure, 1)
            if part.startswith("bassoon") and not away:
                figure = shift(figure, -1)
            line += phrase("-") + figure
        s.put(part, m, line)


def running(j, away, raised, close):
    if close and j == 3:
        seq = "F#3 D3 F#3 B3 B2"
        rhythm = "eeeeh"
    elif away:
        peak = "D#4" if raised else "D4"
        seq = [
            "F#3 G#3 A#3 B3 C#4 A#3 C#4 C#4",
            f"{peak} A#3 {peak} {peak} C#4 A#3 C#4 C#4",
            "F#3 G#3 A#3 B3 C#4 A#3 C#4 C#4",
            f"{peak} A#3 {peak} {peak} C#4",
        ][j]
        rhythm = "eeeeh" if j == 3 else "eeeeeeee"
    else:
        seq = [
            "B2 C#3 D3 E3 F#3 D3 F#3 F#3",
            "E#3 C#3 E#3 E#3 E3 C3 E3 E3",
            "B2 C#3 D3 E3 F#3 D3 F#3 B3",
            "A3 F#3 D3 F#3 A3",
        ][j]
        rhythm = "eeeeh" if j == 3 else "eeeeeeee"
    return phrase(seq, rhythm, accents=(1, 5) if j % 2 else (5,))


def tutti_strings(s, m, j, away, raised, close):
    line = running(j, away, raised, close)
    # The first desk's octave line on pp. 32–33 is realised at pitch.
    s.put("violin1", m, shift(line, 3))
    s.put("violin2", m, shift(line, 2))
    s.put("viola", m, shift(line, 1))
    fall = "B2 A2 G2 F#2"
    jump = fall
    if away:
        fall = "F#3 E#3 D#3 C#3" if raised else "F#3 E3 D3 C#3"
        jump = fall if j % 2 == 0 else ("D#3 C#3 D#3 E#3" if raised else "D3 C#3 D3 E3")
    elif j == 3 and not close:
        jump = fall = "D3 C#3 B2 A2"
    s.unison(m, phrase(f"{jump} {fall}", "eeeeeeee", accents=(1, 5)))


def tutti_brass(s, m, j, away, raised, close):
    # The treble-clef E trumpets sound an octave above the E horns.
    chasing = m in (60, 61, 64, 65)
    sub = "D#4" if raised else "D4"
    if chasing:
        line = tune(j, away=True)
        if j == 3:
            line = line[:3] + [replace(line[3], value="h", dot=False)]
        line = [
            replace(t, pitches=((sub if t.pitches[0] == "D4" else t.pitches[0]), "F#4"))
            for t in line
        ]
        trumpets = shift(line, 1)
    else:
        if away:
            chords = f"{sub}+F#4 F#4" if j % 2 else "F#4 F#4"
        else:
            c = "D4+A4" if j == 3 and not close else "B3+B4"
            chords = f"{c} {c}"
        line = phrase(chords, "hh", accents=(1, 2))
        if m >= 70:
            motif = tune(j, close=close)
            line = [replace(n, pitches=("B3", "B4")) for n in motif]
        trumpets = offbeats("A#4+F#5" if away else "F#4+F#5")
    s.put("trumpet", m, trumpets)
    s.put("horn12", m, line)
    s.put("horn34", m, line)
    if away:
        upper = (sub + "+F#4" if j % 2 else "C#4+F#4", "C#4+F#4")
        root = ("D#3" if raised else "D3") if j % 2 else "F#3"
        bass = f"{root} A#3 F#3 A#3"
        tuba = f"{root[:-1]}2 - F#2 -"
    else:
        upper = inner_pair(j)
        root = "D3" if j == 3 and not close else "B2"
        bass = f"{root} F#3 {root} F#3"
        tuba = f"{root[:-1]}{int(root[-1]) - 1} - " * 2
    s.put("tenor", m, offbeats(*upper))
    s.put("bassTbn", m, phrase(bass, detached=True))
    s.put("tuba", m, phrase(tuba, detached=True))


def percussion(s, m, j, away, close):
    s.put("drum", m, phrase("x - x -"))
    s.put("cymbal", m, offbeats("x"))
    roll = m in (50, 51, 52, 58, 59, 62, 63, 66, 67, 68)
    pitch = "F#2" if (away or (j == 3 and not close)) else "B2"
    if roll:
        line = phrase(pitch, "w", effect="roll")
    elif m in (53, 69):
        line = phrase("F#2", "h", effect="roll") + phrase("F#2 -")
    else:
        line = [
            replace(n, pitches=(pitch,) if n.pitches else (), dot=False)
            for n in tune(j, away=away, close=close)
        ]
    s.put("timpani", m, line)


def pursuit(s):
    # pp. 30–35. B, Più vivo to C, Stringendo al fine.
    for m in range(50, 74):
        j = (m - 50) % 4
        away = 58 <= m <= 65
        raised = 62 <= m <= 65
        close = m == 73
        winds(s, m, j, away)
        tutti_strings(s, m, j, away, raised, close)
        tutti_brass(s, m, j, away, raised, close)
        percussion(s, m, j, away, close)


def blows(s, m):
    # Rehearsal D, pp. 35–37. Write the three small approach notes in the
    # last half beat before the accent, taking time out of the rest.
    resolved = m in (75, 79, 88)
    strikes = {84: 3, 85: 4}.get(m, 1)
    lead = [] if m == 85 else phrase("-")
    end = [] if m in (84, 85) else phrase("-", "h")
    if m != 85:
        for part, pitch in (
            ("tuba", "B1"),
            ("bass", "B1"),
            ("cello", "B2"),
            ("timpani", "B2"),
            ("drum", "x"),
        ):
            names = pitch + " - -"
            if m == 88 and part in ("tuba", "bass", "cello"):
                names = pitch + (" B3 -" if part == "cello" else " B2 -")
            s.put(part, m, phrase(names, "qqh", accents=(1,)))
    approach = phrase("G#5 A5 A#5", "ggg")
    hit = phrase("B5", accents=(1,), detached=True)
    for part, octave in (("piccolo", 1), ("violin2", 0), ("viola", -1)):
        # In bars 84 and 85 the pickup crosses a barline. Land every
        # B exactly on the same beat as the other desks.
        line = [] if m == 85 else phrase("-", "e") + approach
        for i in range(strikes):
            if i < strikes - 1 or m == 84:
                line.append(replace(hit[0], value="e"))
                line += approach
            else:
                line += hit
        for index, note in enumerate(line):
            if note.value == "g" and note.tuplet == "start" and index + 3 < len(line):
                line[index] = replace(note, slur="start")
                line[index + 3] = replace(line[index + 3], slur="stop")
        s.put(part, m, shift(line + end, octave))
    root = "F#5" if resolved else "F5"
    step = "E#5" if resolved else "E5"
    wind = neighbour("D5+" + root, "C#5+" + step)
    s.put("flute", m, lead + shift(wind, 1) * strikes + end)
    s.put("clarinet", m, lead + wind * strikes + end)
    s.put("bassoon1", m, lead + shift(neighbour(root, step), -1) * strikes + end)
    s.put("bassoon2", m, lead + neighbour("D4", "C#4") * strikes + end)
    for part, unresolved, closed in [
        ("oboe", "G#5+B5", "F#5+B5"),
        ("violin1", "B6", "B6"),
        ("horn12", "B3+B4", "D4+B4"),
        ("horn34", "D4+G#4", "D4+B4"),
        ("trumpet", "E#4+E#5", "F#4+F#5"),
        ("tenor", "E#3+G#3", "F#3+B3"),
        ("bassTbn", "D3", "D3"),
        ("cymbal", "x", "x"),
    ]:
        s.put(
            part,
            m,
            lead
            + phrase(closed if resolved else unresolved, accents=(1,), detached=True)
            * strikes
            + end,
        )


def reply(s, m):
    # The first response is all wind and brass. The second gains strings.
    a = phrase("B4 C#5 D5 E5 F#5 D5 F#5 B5", "eeeeeeee", accents=(5,), detached=True)
    b = phrase("A#5 F#5 A#5 C#6 B5", "eeeeh", accents=(1, 5), detached=True)
    for i, notes in enumerate((a, b)):
        bar = m + i
        s.put(
            "piccolo",
            bar,
            (phrase("- -", "hq") + shift(a[-2:], 1))
            if not i
            else shift(b[:4] + phrase("B5 -"), 1),
        )
        s.put(
            "flute",
            bar,
            shift(
                a[:-1] + phrase("-", "e")
                if not i
                else b[:3] + phrase("-", "e") + b[4:],
                1,
            ),
        )
        for part in ("oboe", "clarinet"):
            s.put(
                part,
                bar,
                [
                    replace(n, pitches=low.pitches + n.pitches)
                    for n, low in zip(notes, shift(notes, -1))
                ],
            )
        for part in ("horn12", "horn34"):
            s.put(part, bar, offbeats("A#3+C#4" if i else "B3+D4", "B3+D4"))
        s.put("trumpet", bar, offbeats("F#4+A#4" if i else "G4+B4", "F#4+B4"))
        s.put("tenor", bar, offbeats("F#3+A#3" if i else "G3+B3", "F#3+B3"))
        for part in ("bassoon1", "bassoon2", "bassTbn", "tuba"):
            names = "F#2 - B2 -" if i else "G3 - F#3 -"
            s.put(
                part,
                bar,
                shift(
                    phrase(
                        names,
                        "dede",
                        accents=(
                            1,
                            3,
                        ),
                    ),
                    -1 if part == "tuba" else 0,
                ),
            )
        if m == 80:
            for part, octave in (("violin1", 1), ("violin2", 0), ("viola", -1)):
                s.put(part, bar, shift(notes, octave))
            s.unison(bar, phrase("F#2 - B2 -" if i else "G3 - F#3 -", detached=True))


def score():
    s = Score()
    opening(s)
    exchange(s)
    for m in range(2, 50, 2):
        s.put("drum", m, phrase("x - -", "qqh"))
    pursuit(s)
    for m in (74, 75, 78, 79, 82, 83, 84, 85, 88):
        blows(s, m)
    for m in (76, 80):
        reply(s, m)
    s.put("timpani", 86, phrase("-", "h") + phrase("B2", "h", effect="roll"))
    s.put("timpani", 87, phrase("B2", "w", effect="roll"))
    return write_musicxml(
        "In the Hall of the Mountain King · Peer Gynt, Op. 46, IV",
        "Edvard Grieg",
        "Public domain. C. F. Peters, plate 7188, Leipzig, 1888. Listening edition and orchestral transcription by Cadenza.",
        SOURCE,
        DESKS,
        s.bars,
        88,
        {1: 138, 50: 154},
    )


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument(
        "--write", action="store_true", help="Replace the checked-in XML"
    )
    parser.add_argument(
        "--scan", type=Path, help="Verify the reference scan against its SHA-256"
    )
    args = parser.parse_args()
    if args.scan and sha256(args.scan.read_bytes()).hexdigest() != SCAN:
        raise SystemExit("Unexpected Peters scan")
    output = score()
    if args.write:
        DEST.write_bytes(output)
    if output != DEST.read_bytes():
        raise SystemExit("The checked-in score differs from the transcription")
    print(f"Verified {len(DESKS)} staves in 88 measures · {sha256(output).hexdigest()}")
