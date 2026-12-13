"""Write single-voice orchestral staves, including homorhythmic divisi.

The editor supplies concert pitches. The result contains both written notes
and MusicXML transpositions, so an A clarinet needn't read at concert pitch.
One quarter is 240 divisions, divisible by two, three and five.
"""

from dataclasses import dataclass, replace
from xml.etree import ElementTree as ET

LETTERS = "CDEFGAB"
STEPS = (0, 2, 4, 5, 7, 9, 11)
SYMBOLS = {-2: "flat-flat", -1: "flat", 0: "natural", 1: "sharp", 2: "double-sharp"}


def tag(parent, name, text=None, **attributes):
    child = ET.SubElement(parent, name, **attributes)
    if text is not None:
        child.text = str(text)
    return child


def midi(name):
    return (
        12 * (1 + int(name[-1]))
        + STEPS[LETTERS.index(name[0])]
        + name.count("#")
        - name.count("b")
    )


@dataclass(frozen=True)
class Desk:
    name: str
    clef: str = "G2"
    fifths: int = 2
    # From written to sounding pitch
    steps: int = 0
    semitones: int = 0
    octaves: int = 0
    drum: int = 0

    def written(self, concert):
        octave, letter = divmod(LETTERS.index(concert[0]) - self.steps, 7)
        octave += int(concert[-1]) - self.octaves
        alter = (
            midi(concert)
            - self.semitones
            - (1 + self.octaves + octave) * 12
            - STEPS[letter]
        )
        assert -2 <= alter <= 2, (concert, self.name)
        return LETTERS[letter], alter, octave


# Duration, printed note value, actual and normal tuplet counts.
VALUES = {
    "w": (960, "whole", 1, 1),
    "h": (480, "half", 1, 1),
    "H": (720, "half", 1, 1),
    "q": (240, "quarter", 1, 1),
    "d": (360, "quarter", 1, 1),
    "e": (120, "eighth", 1, 1),
    "s": (60, "16th", 1, 1),
    "t": (80, "eighth", 3, 2),
    "v": (48, "16th", 5, 4),
    "g": (40, "16th", 3, 2),
}


@dataclass(frozen=True)
class Note:
    pitches: tuple[str, ...]
    value: str = "q"
    accent: bool = False
    dot: bool = False
    slur: str = ""
    tuplet: str = ""
    effect: str = ""
    hold: bool = False

    @property
    def ticks(self):
        return VALUES[self.value][0]


def phrase(
    names, rhythm="", *, accents=(), detached=False, slur=False, effect="", hold=False
):
    """Space separates attacks, + joins chord tones, a dash is a rest."""
    tokens = names.split()
    rhythm = rhythm or "q" * len(tokens)
    assert len(tokens) == len(rhythm), (tokens, rhythm)
    result = []
    left = 0
    for i, (token, value) in enumerate(zip(tokens, rhythm), 1):
        tuplet = ""
        actual = VALUES[value][2]
        if actual > 1 and not left:
            assert rhythm[i - 1 : i - 1 + actual] == value * actual
            left = actual
            tuplet = "start"
        if left:
            left -= 1
            if left == 0:
                tuplet = "stop"
        boundary = {1: "start", len(tokens): "stop"}.get(i, "") if slur else ""
        hits = tuple(token.split("+")) if token != "-" else ()
        result.append(
            Note(hits, value, i in accents, detached, boundary, tuplet, effect, hold)
        )
    assert not left
    return result


def shift(notes, octaves):
    return [
        replace(
            note,
            pitches=tuple(p[:-1] + str(int(p[-1]) + octaves) for p in note.pitches),
        )
        for note in notes
    ]


def _beams(bar, index, level):
    def group(j):
        if not (0 <= j < len(bar)) or not bar[j].pitches:
            return False
        return bar[j].value in ("estvg" if level == 1 else "svg")

    if not group(index):
        return ""
    t = sum(n.ticks for n in bar[:index])
    end = t + bar[index].ticks
    unit = 240 if any(n.value in "stvg" for n in bar) else 480
    prev = t % unit != 0 and group(index - 1)
    after = end % unit != 0 and group(index + 1)
    if prev:
        return "continue" if after else "end"
    if after:
        return "begin"
    return ""


def _notation(n, note, rest):
    if not (
        note.slur
        or note.tuplet
        or note.hold
        or (
            not rest and (note.accent or note.dot or note.effect in ("stopped", "roll"))
        )
    ):
        return
    marks = tag(n, "notations")
    if note.slur:
        tag(marks, "slur", type=note.slur, number="1")
    if note.tuplet:
        tag(marks, "tuplet", type=note.tuplet, number="1", bracket="no")
    if note.hold:
        tag(marks, "fermata", type="upright")
    if rest:
        return
    if note.effect == "stopped":
        tag(tag(marks, "technical"), "stopped")
    if note.effect == "roll":
        tag(tag(marks, "ornaments"), "tremolo", "2", type="single")
    if note.accent or note.dot:
        marks = tag(marks, "articulations")
        if note.accent:
            tag(marks, "accent")
        if note.dot:
            tag(marks, "staccato")


def _measure(parent, desk, bars, number, tempo):
    code = parent.get("id")
    bar = bars.get(number, phrase("-", "w", hold=number == 1))
    assert sum(n.ticks for n in bar) == 960, (code, number, bar)
    m = tag(parent, "measure", number=str(number))
    if number == 1:
        a = tag(m, "attributes")
        tag(a, "divisions", 240)
        tag(tag(a, "key"), "fifths", desk.fifths)
        time = tag(a, "time", symbol="common")
        tag(time, "beats", 4)
        tag(time, "beat-type", 4)
        clef = tag(a, "clef")
        tag(clef, "sign", "percussion" if desk.drum else desk.clef[0])
        tag(clef, "line", desk.clef[1])
        if desk.semitones or desk.octaves:
            tr = tag(a, "transpose")
            tag(tr, "diatonic", desk.steps)
            tag(tr, "chromatic", desk.semitones)
            if desk.octaves:
                tag(tr, "octave-change", desk.octaves)
    if tempo:
        tag(m, "sound", tempo=str(tempo))
    sig = desk.fifths
    order = "FCGDAEB" if sig >= 0 else "BEADGCF"
    key = dict.fromkeys(order[: abs(sig)], 1 if sig >= 0 else -1)
    state = {}
    for i, note in enumerate(bar):
        value = note.value
        ticks, kind, actual, normal = VALUES[value]
        for j, concert in enumerate(note.pitches or ("",)):
            attrs = {"id": f"n{code}-{number}-{i + 1}-{j + 1}"}
            if note.effect == "pizz" and concert:
                attrs["pizzicato"] = "yes"
            n = tag(m, "note", **attrs)
            if j:
                tag(n, "chord")
            accidental = ""
            if not concert:
                tag(n, "rest", **({"measure": "yes"} if value == "w" else {}))
            elif desk.drum:
                assert len(note.pitches) == 1
                u = tag(n, "unpitched")
                tag(u, "display-step", "B")
                tag(u, "display-octave", 4)
            else:
                step, alter, octave = desk.written(concert)
                p = tag(n, "pitch")
                tag(p, "step", step)
                if alter:
                    tag(p, "alter", alter)
                tag(p, "octave", octave)
                if alter != state.get((step, octave), key.get(step, 0)):
                    accidental = SYMBOLS[alter]
                state[step, octave] = alter
            tag(n, "duration", ticks)
            if desk.drum and concert:
                tag(n, "instrument", id=f"{code}-sound")
            tag(n, "voice", 1)
            if concert or value != "w":
                tag(n, "type", kind, **({"size": "cue"} if value == "g" else {}))
            if value in ("d", "H"):
                tag(n, "dot")
            if accidental:
                tag(n, "accidental", accidental)
            if actual > 1:
                ratio = tag(n, "time-modification")
                tag(ratio, "actual-notes", actual)
                tag(ratio, "normal-notes", normal)
            if desk.drum and concert:
                tag(n, "notehead", "x" if desk.drum == 49 else "normal")
            if j == 0:
                for level in (1, 2):
                    beam = _beams(bar, i, level)
                    if beam:
                        tag(n, "beam", beam, number=str(level))
                _notation(n, note, not concert)
    return m


def write_musicxml(title, composer, rights, source, desks, bars, count, tempos):
    root = ET.Element("score-partwise", version="4.0")
    tag(tag(root, "work"), "work-title", title)
    identity = tag(root, "identification")
    tag(identity, "creator", composer, type="composer")
    tag(identity, "rights", rights)
    tag(identity, "source", source)
    parts = tag(root, "part-list")
    group = tag(parts, "part-group", type="start", number="1")
    tag(group, "group-symbol", "bracket")
    tag(group, "group-barline", "yes")
    for code, desk in desks.items():
        sp = tag(parts, "score-part", id=code)
        tag(sp, "part-name", desk.name)
        if desk.drum:
            inst = tag(sp, "score-instrument", id=f"{code}-sound")
            tag(inst, "instrument-name", desk.name)
            midi_info = tag(sp, "midi-instrument", id=f"{code}-sound")
            tag(midi_info, "midi-channel", 10)
            tag(midi_info, "midi-unpitched", desk.drum + 1)
    tag(parts, "part-group", type="stop", number="1")
    for i, (code, desk) in enumerate(desks.items()):
        staff = tag(root, "part", id=code)
        assert bars[code] and all(0 < num <= count for num in bars[code])
        for number in range(1, count + 1):
            m = _measure(
                staff, desk, bars[code], number, tempos.get(number) if i == 0 else None
            )
        tag(tag(m, "barline", location="right"), "bar-style", "light-heavy")
    ET.indent(root)
    return ET.tostring(root, encoding="utf-8", xml_declaration=True) + b"\n"
