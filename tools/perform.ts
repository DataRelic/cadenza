import assert from "node:assert/strict"
import type { TimeMapEntry } from "verovio"
import type { Measure, NoteEvent, Part, PerformanceData, Piece } from "../src/model.ts"
import { playEnsemble } from "./articulation.ts"

export interface SourceNote {
  /** The MusicXML part ID for a staff within an ensemble. */
  part?: string
  staff: number
  pitch: number
  writtenPitch?: number
  technique?: NoteEvent["technique"]
  tiedFrom?: string
  velocity?: number
  voice?: number
  accented?: boolean
  staccato?: boolean
  slurred?: boolean
  grace?: boolean
  fermata?: boolean
  strokes?: number
  trillPitch?: number
}

export interface Source {
  notes: Map<string, SourceNote>
  numbers: Map<string, string>
  timeline: TimeMapEntry[]
}

function shape(points: Piece["performance"]["phrasing"], position: number) {
  const i = points.findIndex(([measure]) => measure > position)
  const [a, rate, velocity] = points[i < 0 ? points.length - 1 : Math.max(0, i - 1)]
  if (i <= 0) return { rate, velocity }
  const [b, nextRate, nextVelocity] = points[i]
  const mix = (position - a) / (b - a)
  return { rate: rate + (nextRate - rate) * mix, velocity: velocity + (nextVelocity - velocity) * mix }
}

// Two voices can share a piano key. One hammer strikes, but the written
// voices may move on at different times and both heads need their own IDs.
function playPiano(
  notes: NoteEvent[],
  measures: Measure[],
  source: Source,
  piano: NonNullable<Piece["performance"]["piano"]>,
) {
  const lifts = new Map<number, number>()
  for (const [from, to, count] of piano.pedal) {
    assert(to >= from && to <= measures.length, "Pedal outside score")
    for (let i = from; i <= to; i++) {
      assert(!lifts.has(i), "Overlapping pedal changes")
      lifts.set(i, count)
    }
  }
  const keys = new Map<string, NoteEvent>()
  const melody = new Map<string, number>()
  for (const note of notes) {
    const chord = `${note.part}/${note.startSec}`
    const key = `${chord}/${note.pitch}`
    const other = keys.get(key)
    if (other) {
      // When a melody touches an accompaniment note, keep the colour
      // of the hand that actually continues to hold the key.
      if (note.durSec > other.durSec) other.staff = note.staff
      other.glyphs.push(...note.glyphs)
      for (const glyph of other.glyphs) {
        const printed = source.notes.get(glyph.id)?.staff
        if (printed === other.staff) delete glyph.printedStaff
        else glyph.printedStaff = printed
      }
      other.durSec = Math.max(other.durSec, note.durSec)
      other.velocity = Math.max(other.velocity, note.velocity)
    } else {
      keys.set(key, note)
    }
    if (note.staff === 1) melody.set(chord, Math.max(note.pitch, melody.get(chord) ?? 0))
  }
  const attacks = Array.from(keys.values())
  // Walk backwards so each key knows its next strike. Pedal can extend
  // the sample until then without extending the highlighted notehead.
  const following = new Map<string, number>()
  for (let i = attacks.length - 1; i >= 0; i--) {
    const note = attacks[i]
    const info = source.notes.get(note.id)
    const top = melody.get(`${note.part}/${note.startSec}`) === note.pitch
    const balance = note.staff === 2 ? piano.lowerBalance : top ? piano.melodyBoost : 0
    note.velocity = Math.max(
      1,
      Math.min(127, Math.round(note.velocity + balance + (info?.accented ? 5 : 0))),
    )
    let held = note.durSec * (info?.staccato ? 0.46 : 1)
    const changes = lifts.get(note.measure)
    if (changes) {
      const { startSec, endSec } = measures[note.measure - 1]
      const step = (endSec - startSec) / changes
      const beat = Math.floor((note.startSec - startSec + 0.028) / step)
      const lift = Math.min(endSec, startSec + (beat + 1) * step) - 0.018
      held = Math.max(held, lift - note.startSec)
    }
    const key = `${note.part}/${note.pitch}`
    const next = following.get(key) ?? Infinity
    note.holdSec = Math.min(held, next - note.startSec)
    following.set(key, note.startSec)
  }
  return attacks
}

export function perform(source: Source, piece: Piece): PerformanceData {
  const { phrasing, accent, tailSec, rubatoMs, piano } = piece.performance
  const orchestral = piece.presentation === "orchestra"
  const ensemble = piece.presentation === "ensemble" || orchestral
  const parts = new Map(piece.parts.map((part) => [part.id, part]))
  assert(parts.size === piece.parts.length, "Duplicate part ID")
  if (ensemble) {
    assert(piece.performance.ensemble && !piano, "Expected an ensemble performance")
    for (const part of parts.values()) {
      assert(
        part.staves.length === 1 && part.staves[0].number === 1,
        "Expected one local staff per ensemble part",
      )
      assert(
        (part.family === "strings" && ["Violin", "Viola", "Cello"].includes(part.instrument)) ||
          (part.family === "woodwind" && ["Flute", "Oboe"].includes(part.instrument)) ||
          (orchestral &&
            ((part.family === "strings" && part.instrument === "Double bass") ||
              (part.family === "woodwind" &&
                ["Piccolo", "Clarinet", "Bassoon"].includes(part.instrument)) ||
              (part.family === "brass" &&
                ["Horn", "Trumpet", "Trombone", "Bass trombone", "Tuba"].includes(part.instrument)) ||
              (part.family === "percussion" &&
                ["Bass drum", "Cymbals", "Timpani"].includes(part.instrument)))),
        `Unsupported ${part.family} instrument ${part.instrument}`,
      )
      assert(
        !part.solo || (!orchestral && part.instrument === "Violin"),
        "Solo override requires a chamber violin",
      )
    }
  }
  if (orchestral) {
    assert(piece.seating, "Missing orchestral seating")
    const seats = piece.seating.flat()
    assert.deepEqual(
      seats.flatMap((s) => s.parts).sort(),
      [...parts.keys()].sort(),
      "Seat each part exactly once",
    )
    for (const seat of seats) {
      assert(
        new Set(seat.parts.map((id) => parts.get(id)?.family)).size === 1,
        "A desk cannot mix families",
      )
    }
  }
  const byStaff = new Map<number, Part>()
  for (const part of piece.parts) {
    const voices = new Set<number>()
    for (const staff of part.staves) {
      if (!ensemble) {
        assert(!byStaff.has(staff.number), "Duplicate staff number")
        byStaff.set(staff.number, part)
      }
      for (const voice of staff.voices ?? []) {
        assert(!voices.has(voice), "Duplicate voice within part")
        voices.add(voice)
      }
    }
  }
  const { timeline } = source
  const marks = timeline.filter((event) => event.measureOn)
  assert(marks.length && marks[0].tstamp === 0, "Score must start with a measure")
  let through = 0
  for (const span of piece.analysis) {
    assert(span.from === through + 1 && span.to >= span.from, "Analysis must be continuous")
    if (ensemble) {
      assert(
        span.focus && new Set(span.focus).size === 2 && span.focus.every((id) => parts.has(id)),
        "Expected a pair of distinct focus parts",
      )
      if (orchestral) {
        const selected = span.staves
        assert(
          selected &&
            new Set(selected).size === 4 &&
            selected.every((id) => parts.has(id)) &&
            span.focus.every((id) => selected.includes(id)),
          "A listening score needs four staves including its focus pair",
        )
      }
    }
    through = span.to
  }
  assert.equal(through, marks.length, "Analysis must cover the unfolded score")
  assert(
    phrasing.every(([m], i) => (i === 0 || m > phrasing[i - 1][0]) && m < marks.length + 1),
    "Phrasing points must be ordered and in range",
  )
  const measures = marks.map(({ measureOn }, i) => {
    const number = source.numbers.get(measureOn ?? "")
    assert(number, "No printed number for measure")
    return { index: i + 1, number, startSec: 0, endSec: 0 }
  })
  const notes: NoteEvent[] = []
  const byId = new Map<string, NoteEvent>()
  const last = timeline[timeline.length - 1]
  assert(last.off?.length || last.restsOff?.length, "Missing final offset")
  let m = -1
  let sec = 0
  let previousRate = phrasing[0][1]
  let previousMs = 0
  let previousTime = -1
  for (const item of timeline) {
    if (item.measureOn) m++
    const q0 = marks[m].qstamp
    const q1 = (marks[m + 1] ?? last).qstamp
    assert(
      q1 !== undefined && q0 !== undefined && q1 > q0 && item.qstamp !== undefined,
      "Invalid quarter-note timeline",
    )
    const fraction = (item.qstamp - q0) / (q1 - q0)
    const { rate, velocity } = shape(phrasing, m + 1 + fraction)
    // Integrate reciprocal tempo over each Verovio interval by the trapezoid
    // rule (milliseconds to seconds, divided by two). Apply rubato to the
    // resulting timestamp only, so local offsets never accumulate as drift.
    sec += (item.tstamp - previousMs) * 0.0005 * (1 / rate + 1 / previousRate)
    previousRate = rate
    previousMs = item.tstamp
    const grid = fraction * rubatoMs.length
    const slot = Math.floor(grid)
    const lean =
      rubatoMs[slot % rubatoMs.length] * (1 - grid + slot) +
      rubatoMs[(slot + 1) % rubatoMs.length] * (grid - slot)
    const t = Math.round((sec + lean / 1000) * 1e6) / 1e6
    assert(t >= previousTime && rubatoMs[0] === 0, "Rubato moves a barline or reorders events")
    previousTime = t
    if (item.measureOn) {
      measures[m].startSec = t
      if (m > 0) measures[m - 1].endSec = t
    }
    for (const id of item.off ?? []) {
      const note = byId.get(id)
      assert(note && note.startSec < t, `Unpaired note off ${id}`)
      note.durSec = t - note.startSec
      if (note.technique === "roll") note.endVelocity = Math.round(velocity)
      note.glyphs[note.glyphs.length - 1].endSec = t
    }
    for (const id of item.on ?? []) {
      const info = source.notes.get(id)
      assert(info, `Unmapped note ${id}`)
      const part = info.part ? parts.get(info.part) : byStaff.get(info.staff)
      assert(part, `Missing part for staff ${info.staff}`)
      const home =
        part.staves.find((s) => info.voice && s.voices?.includes(info.voice))?.number ?? info.staff
      const glyph = {
        id,
        startSec: t,
        endSec: 0,
        ...(home === info.staff ? {} : { printedStaff: info.staff }),
      }
      if (info.tiedFrom) {
        const first = byId.get(info.tiedFrom)
        assert(
          first && first.pitch === info.pitch && Math.abs(first.startSec + first.durSec - t) < 0.002,
          `Broken tie ${id}`,
        )
        first.glyphs.push(glyph)
        byId.set(id, first)
      } else {
        const weight = accent[Math.floor(fraction * accent.length + 1e-6) % accent.length]
        const touch = Math.round(
          (info.velocity ?? velocity) + weight + (orchestral && info.accented ? 7 : 0),
        )
        const note: NoteEvent = {
          id,
          part: part.id,
          instrument: part.instrument,
          family: part.family,
          staff: home,
          pitch: info.pitch,
          ...(info.writtenPitch === undefined ? {} : { writtenPitch: info.writtenPitch }),
          ...(info.technique ? { technique: info.technique } : {}),
          velocity: Math.min(127, Math.max(1, touch)),
          measure: m + 1,
          startSec: t,
          durSec: 0,
          glyphs: [glyph],
        }
        notes.push(note)
        byId.set(id, note)
      }
    }
  }
  assert(
    notes.length && notes.every((n) => n.glyphs.every((g) => g.endSec > g.startSec)),
    "Incomplete note(s)",
  )
  measures[m].endSec = Math.round(sec * 1e6) / 1e6
  return {
    notes: ensemble
      ? playEnsemble(notes, source, piece.performance.ensemble?.trillRate, orchestral)
      : piano
        ? playPiano(notes, measures, source, piano)
        : notes,
    measures,
    durationSec: Math.round((sec + tailSec) * 1e6) / 1e6,
  }
}
