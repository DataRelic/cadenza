import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it } from "vitest"
import { pieceSchema } from "../src/model.ts"
import { cursorAt, frameAt } from "../src/music.ts"
import { ingest } from "../tools/engrave.ts"
import { perform } from "../tools/perform.ts"

const manifest = pieceSchema.parse(JSON.parse(readFileSync("pieces/bwv-846/piece.json", "utf8")))
const score = readFileSync("pieces/bwv-846/score.musicxml", "utf8")

describe("Bach BWV 846 from MusicXML", () => {
  let result: Awaited<ReturnType<typeof ingest>>
  beforeAll(async () => {
    result = await ingest(score, manifest)
  }, 25000)
  it("uses the verified public-domain encoding and plays all 35 measures", () => {
    expect(createHash("sha256").update(score).digest("hex")).toBe(
      "69da25df5759cfd1565e439917af1ac20fabfe7eafab03f81d72594e9b4c2bbc",
    )
    const { notes, measures, durationSec } = result.data
    expect(measures).toHaveLength(35)
    expect(notes).toHaveLength(549)
    expect(notes.flatMap((n) => n.glyphs)).toHaveLength(617)
    expect(notes.slice(0, 8).map((n) => n.pitch)).toEqual([60, 64, 67, 72, 76, 67, 72, 76])
    expect(notes.slice(-5).map((n) => n.pitch)).toEqual([36, 48, 64, 67, 72])
    expect(measures[33].endSec - measures[33].startSec).toBeGreaterThan(4)
    expect(durationSec).toBeCloseTo(132.81, 2)
    expect(
      notes.every(
        (n) =>
          n.part === "P1" &&
          n.instrument === "Grand piano" &&
          n.family === "keyboard" &&
          [1, 2].includes(n.staff),
      ),
    ).toBe(true)
  })
  it("merges ties for sound and switches the corresponding printed heads at each tie", () => {
    const data = result.data
    const finger = data.notes[1]
    expect(finger.glyphs).toHaveLength(2)
    const boundary = finger.glyphs[1].startSec
    const before = frameAt(data, boundary - 0.001)
    const after = frameAt(data, boundary)
    expect(before.active).toContain(finger)
    expect(after.active).toContain(finger)
    expect(before.heads).toContain(finger.id)
    expect(after.heads).not.toContain(finger.id)
    expect(after.heads).toContain(finger.glyphs[1].id)
    expect(frameAt(data, 1.904).active.map((n) => n.pitch)).toEqual([60])
  })
  it("keeps all 617 source glyphs on each layout and every anchor in bounds", () => {
    const { pages, data } = result
    for (const count of [1, 2, 4]) {
      expect(pages[count].length).toBe(Math.ceil(35 / count))
      for (const page of pages[count]) {
        expect(page.svg).not.toContain("bounding-box")
        expect(page.svg).not.toContain("<script")
        expect(page.svg).toContain('class="grpSym"')
        for (const [i, [t, x]] of page.anchors.entries()) {
          expect(cursorAt(page, t)).toBeCloseTo(x)
          expect(x).toBeGreaterThanOrEqual(0)
          expect(x).toBeLessThanOrEqual(1)
          if (i) expect(x).toBeGreaterThanOrEqual(page.anchors[i - 1][1])
        }
      }
      for (const note of data.notes) {
        const page = pages[count].find((p) => p.to >= note.measure)
        for (const glyph of note.glyphs)
          expect(page?.svg.includes(`id="${glyph.id}" class="note"`)).toBe(true)
      }
    }
  })
  it("has the expected sounds at fixed frames in both directions", () => {
    for (const [t, pitches] of [
      [125, [36, 48, 64, 67, 72]],
      [19.02, [60, 62, 66]],
      [0, [60]],
      [0.8, [60, 64, 72]],
      [0.5, [60, 64, 67]],
      [131, []],
    ] as const) {
      const f = frameAt(result.data, t)
      expect(f.active.map((n) => n.pitch)).toEqual(pitches)
      expect(f.heads.length).toBe(pitches.length)
    }
  })
})

it("applies real tempo changes and unfolds a repeated measure, including its tied continuations", async () => {
  // Exercise the same licensed score, with a repeat around the first bar
  // and a double-time mark at the beginning of the second.
  const xml = score
    .replace(
      '<measure number="1">',
      '<measure number="1"><barline location="left"><repeat direction="forward"/></barline>',
    )
    .replace(
      "</measure>",
      '<barline location="right"><repeat direction="backward"/></barline></measure>',
    )
    .replace(
      '<measure number="2">',
      '<measure number="2"><direction><direction-type><words/></direction-type><sound tempo="132"/></direction>',
    )
  const altered = {
    ...manifest,
    analysis: [{ ...manifest.analysis[0], to: 36 }],
    performance: {
      ...manifest.performance,
      phrasing: [[1, 1, 64] as [number, number, number]],
      rubatoMs: [0],
    },
  }
  const { data, pages } = await ingest(xml, altered, [4])
  expect(data.measures.slice(0, 4).map((m) => m.number)).toEqual(["1", "1", "2", "3"])
  expect(data.measures[1].startSec).toBeCloseTo(240 / 66, 2)
  expect(data.measures[2].startSec).toBeCloseTo(480 / 66, 2)
  expect(data.measures[3].startSec - data.measures[2].startSec).toBeCloseTo(240 / 132, 2)
  expect(data.notes).toHaveLength(565)
  expect(data.notes[17].glyphs).toHaveLength(2)
  expect(pages[4][0].svg).toContain(data.notes[17].id)
}, 15000)

it("rejects overlapping analysis, duplicate staves and invalid ties", () => {
  const source = {
    numbers: new Map([["m", "1"]]),
    notes: new Map([["a", { staff: 1, pitch: 61, tiedFrom: "missing" }]]),
    timeline: [
      { qstamp: 0, tstamp: 0, measureOn: "m", on: ["a"] },
      { qstamp: 1, tstamp: 500, off: ["a"] },
    ],
  }
  const simple = {
    ...manifest,
    analysis: [{ ...manifest.analysis[0], to: 1 }],
    performance: { ...manifest.performance, phrasing: [[1, 1, 64] as [number, number, number]] },
  }
  expect(() =>
    perform(source, { ...simple, analysis: [...simple.analysis, ...simple.analysis] }),
  ).toThrow(/continuous/)
  const [part] = simple.parts
  expect(() => perform(source, { ...simple, parts: [part, part] })).toThrow(/Duplicate part ID/)
  expect(() =>
    perform(source, { ...simple, parts: [{ ...part, staves: [part.staves[0], part.staves[0]] }] }),
  ).toThrow(/Duplicate staff/)
  expect(() => perform(source, simple)).toThrow(/Broken tie/)
})
