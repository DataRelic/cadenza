import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it } from "vitest"
import { pieceSchema } from "../src/model.ts"
import { cursorAt, frameAt } from "../src/music.ts"
import { auditorium } from "../src/orchestra.ts"
import { ingest } from "../tools/engrave.ts"
import { perform, type Source } from "../tools/perform.ts"

const dir = "pieces/mountain-king/"
const piece = pieceSchema.parse(JSON.parse(readFileSync(`${dir}piece.json`, "utf8")))
const raw = readFileSync(dir + piece.score, "utf8")

describe("Peer Gynt, Op. 46, IV", () => {
  let concert: Awaited<ReturnType<typeof ingest>>
  beforeAll(async () => {
    concert = await ingest(raw, piece)
  }, 90000)

  it("brings all twenty staves into one accelerating, repeatable performance", () => {
    const { data } = concert
    expect(data.measures).toHaveLength(88)
    expect(data.durationSec).toBeCloseTo(158.786755, 5)
    expect(data.notes).toHaveLength(5772)
    expect(new Set(data.notes.map((n) => n.id)).size).toBe(data.notes.length)
    expect(new Set(data.notes.map((n) => n.startSec)).size).toBe(848)
    expect(new Set(data.notes.map((n) => n.instrument)).size).toBe(17)
    expect(new Set(data.notes.map((n) => n.part))).toEqual(new Set(piece.parts.map((p) => p.id)))
    expect(piece.seating?.flat()).toHaveLength(18)
    const bpm = (bar: number) => {
      const m = data.measures[bar - 1]
      return 240 / (m.endSec - m.startSec)
    }
    expect(bpm(2)).toBeCloseTo(103.5, 0)
    expect(bpm(50)).toBeGreaterThan(150)
    expect(bpm(85)).toBeGreaterThan(190)
    expect(frameAt(data, 0).active.map((n) => n.pitch)).toEqual([54, 66])
    expect(frameAt(data, 153.4).active.map((n) => n.part)).toEqual(["timpani"])
    expect(frameAt(data, data.durationSec).active).toEqual([])
    const rolls = data.notes.filter((n) => n.technique === "roll")
    expect(rolls).toHaveLength(14)
    expect(rolls.at(-1)).toMatchObject({ measure: 87, velocity: 67, endVelocity: 123 })
    expect(data.notes.filter((n) => n.technique === "pizzicato")).toHaveLength(553)
    expect(data.notes.filter((n) => n.technique === "stopped")).toHaveLength(12)
    expect(
      data.notes
        .filter((n) => n.part === "cello")
        .slice(0, 7)
        .map((n) => n.pitch),
    ).toEqual([47, 49, 50, 52, 54, 50, 54])
  })

  it("transposes in opposite directions and keeps both players under a single wind slur", () => {
    const { notes } = concert.data
    const shifts: Record<string, number> = {
      horn12: -8,
      horn34: -8,
      trumpet: 4,
      clarinet: -3,
      piccolo: 12,
      bass: -12,
    }
    expect(notes.every((n) => n.pitch - (n.writtenPitch ?? n.pitch) === (shifts[n.part] ?? 0))).toBe(
      true,
    )
    const flute = notes.filter((n) => n.part === "flute" && n.measure === 74)
    expect(flute.map((n) => n.pitch)).toEqual([86, 89, 85, 88, 86, 89])
    expect(flute.map((n) => n.stroke)).toEqual([undefined, undefined, "slur", "slur", "slur", "slur"])
    for (const [part, pitch] of [
      ["cymbal", 49],
      ["drum", 36],
    ] as const) {
      expect(new Set(notes.filter((n) => n.part === part).map((n) => n.pitch))).toEqual(new Set([pitch]))
    }
    const last = notes.find((n) => n.id === "ncymbal-88-2-1")
    if (!last) throw new Error("Missing final chord")
    expect(notes.filter((n) => n.startSec === last.startSec)).toHaveLength(25)
    for (const m of [74, 75, 78, 79, 82, 83, 84, 85, 88]) {
      const chords = notes.filter((n) => n.part === "cymbal" && n.measure === m)
      expect(chords).toHaveLength(m === 84 ? 3 : m === 85 ? 4 : 1)
      for (const hit of chords) {
        const on = notes.filter((n) => n.startSec === hit.startSec)
        for (const part of ["piccolo", "violin2", "viola"])
          expect(on.some((n) => n.part === part)).toBe(true)
      }
    }
  })

  it("prints each featured voice at its own written pitch and keeps the cursor on its attacks", () => {
    const { pages, data } = concert
    for (const count of [1, 2, 4]) {
      let through = 0
      const printed = new Set<string>()
      for (const page of pages[count]) {
        expect(page.from).toBe(through + 1)
        through = page.to
        const ids = page.labels?.map((l) => l.part) ?? []
        expect(ids).toHaveLength(count === 4 ? 4 : 2)
        for (let i = page.from; i <= page.to; i++) {
          const cue = piece.analysis.find((c) => c.to >= i)
          expect(new Set(ids)).toEqual(new Set(count === 4 ? cue?.staves : cue?.focus))
        }
        const ink = new Set(
          Array.from(page.svg.matchAll(/id="(n[\w-]+)" class="note"/g), (match) => match[1]),
        )
        const selected = data.notes.filter(
          (n) => n.measure >= page.from && n.measure <= page.to && ids.includes(n.part),
        )
        expect(ink).toEqual(new Set(selected.map((n) => n.id)))
        for (const note of selected) printed.add(note.id)
        const times = new Set(selected.map((n) => n.startSec))
        times.add(data.measures[page.from - 1].startSec)
        times.add(data.measures[page.to - 1].endSec)
        expect(page.anchors.map((a) => a[0])).toEqual([...times].sort((a, b) => a - b))
        for (const [t, x] of page.anchors) expect(cursorAt(page, t)).toBeCloseTo(x, 6)
      }
      expect(through).toBe(88)
      expect(printed.size).toBe(count === 4 ? 1804 : 1066)
    }
    expect(new Set(pages[4].flatMap((p) => p.labels?.map((l) => l.part)))).toEqual(
      new Set(piece.parts.map((p) => p.id)),
    )
  })
})

it("rejects duplicated seats, mixed families and unprinted focus parts", () => {
  const source: Source = {
    notes: new Map(),
    numbers: new Map(),
    timeline: [{ measureOn: "a", tstamp: 0, qstamp: 0 }],
  }
  const bad = structuredClone(piece)
  const seat = bad.seating?.[0][0]
  if (!seat) throw new Error("No seats")
  seat.parts.push("cello")
  expect(() => perform(source, bad)).toThrow(/Seat each part/)
  seat.parts.pop()
  const front = bad.seating?.[1][0]
  if (!front) throw new Error("Missing front row")
  ;[seat.parts[0], front.parts[0]] = [front.parts[0], seat.parts[0]]
  expect(() => perform(source, bad)).toThrow(/mix families/)
  const score = structuredClone(piece)
  score.analysis[0].focus = ["cymbal", "drum"]
  expect(() => perform(source, score)).toThrow(/listening score/)
})

it("makes room for four short rows on a phone and keeps the crown and bridge in frame", () => {
  for (const [w, h, caption, small] of [
    [1440, 499, 252, false],
    [390, 532, 135, true],
    [320, 316, 106, true],
    [844, 228, 104, false],
    [820, 853, 231, false],
  ] as const) {
    const { narrow, top, row, size, imageHeight } = auditorium(w, h, caption)
    expect(narrow).toBe(small)
    expect(size).toBeGreaterThan(10)
    expect(top + imageHeight * 0.56).toBeLessThan(h - row * (small ? 4 : 2))
    expect(top + imageHeight * 0.56).toBeGreaterThan(caption - 3)
  }
})
