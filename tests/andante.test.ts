import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it } from "vitest"
import { type NoteEvent, pieceSchema } from "../src/model.ts"
import { cursorAt, frameAt } from "../src/music.ts"
import { playEnsemble } from "../tools/articulation.ts"
import { ingest } from "../tools/engrave.ts"
import { perform, type Source } from "../tools/perform.ts"

const dir = "pieces/brandenburg-2-andante/"
const piece = pieceSchema.parse(JSON.parse(readFileSync(`${dir}piece.json`, "utf8")))
const raw = readFileSync(dir + piece.score, "utf8")

describe("Brandenburg No. 2, II. Andante", () => {
  let concert: Awaited<ReturnType<typeof ingest>>
  beforeAll(async () => {
    concert = await ingest(raw, piece)
  }, 30000)

  it("brings the same six notes back in three colours over the moving bass", () => {
    const { notes, measures, durationSec } = concert.data
    expect(measures).toHaveLength(65)
    expect(durationSec).toBeCloseTo(184.802702, 5)
    expect(notes).toHaveLength(1172)
    expect(new Set(notes.map((n) => n.id)).size).toBe(notes.length)
    expect(new Set(notes.flatMap((n) => n.glyphs.map((g) => g.id))).size).toBe(987)
    const parts = piece.parts.map(({ id }) => notes.filter((n) => n.part === id))
    expect(parts.map((line) => line.length)).toEqual([238, 271, 298, 365])
    for (const [i, line] of parts.entries()) {
      const part = piece.parts[i]
      expect(
        line.every(
          (n, j) =>
            n.family === part.family &&
            n.instrument === part.instrument &&
            n.staff === 1 &&
            n.durSec > 0 &&
            (!j || n.startSec + 1e-6 >= line[j - 1].startSec + line[j - 1].durSec),
        ),
      ).toBe(true)
    }
    const [flute, oboe, violin, cello] = parts
    expect(cello.slice(0, 6).map((n) => n.pitch)).toEqual([50, 57, 53, 57, 50, 57])
    for (const [i, line] of [violin, oboe, flute].entries()) {
      expect(line[0].measure).toBe(1 + i * 2)
      expect(line[0].startSec).toBe(cello[i * 12 + 4].startSec)
      expect(line.slice(0, 6).map((n) => n.pitch - (i === 2 ? 12 : 0))).toEqual([69, 70, 69, 67, 70, 69])
    }
    expect(oboe[1].stroke).toBeUndefined()
    expect(oboe[2].stroke).toBe("slur")
    expect(flute[2].stroke).toBeUndefined()
    expect(frameAt(concert.data, 65.8).active.map((n) => n.part)).toEqual(["violin", "cello"])
    expect(frameAt(concert.data, durationSec).heads).toEqual([])
  })

  it("keeps every grace, tied note and trill on the right head, including the final fermata", () => {
    const { data, pages } = concert
    expect(data.notes.filter((n) => n.stroke === "grace")).toHaveLength(5)
    expect(data.notes.filter((n) => n.glyphs.length > 1)).toHaveLength(5)
    const trills = data.notes.filter((n) => n.stroke === "trill")
    expect(trills).toHaveLength(222)
    expect(new Set(trills.map((n) => n.glyphs[0].id)).size).toBe(32)
    for (const n of data.notes) {
      const frame = frameAt(data, n.startSec)
      expect(frame.active).toContain(n)
      expect(frame.heads).toContain(n.glyphs[0].id)
      expect(new Set(frame.active.map((n) => n.part)).size).toBe(frame.active.length)
    }
    const last = trills.filter((n) => n.measure === 65)
    expect(last).toHaveLength(24)
    expect(last.map((n) => n.pitch)).toEqual(Array(12).fill([67, 66]).flat())
    expect(last.at(-1)?.durSec).toBeGreaterThan(0.65)
    const page = pages[4].at(-1)
    const finalViolin = page?.svg.split('id="nviolin-65-1-1"')[1].split('class="staff"')[0]
    expect(finalViolin).toContain('class="accid"><use xlink:href="#E262-')
    expect(page?.svg.match(/class="fermata"/g)).toHaveLength(4)
    expect(
      frameAt(data, 183.17)
        .active.map((n) => n.pitch)
        .sort((a, b) => a - b),
    ).toEqual([38, 62, 66, 74])
    expect(frameAt(data, data.measures[64].endSec).heads).toEqual([])
  })

  it("follows the entering players at both small widths and tracks every visible onset", () => {
    const { data, pages } = concert
    for (const count of [1, 2, 4]) {
      let next = 1
      for (const page of pages[count]) {
        expect(page.from).toBe(next)
        next = page.to + 1
        const ids = page.labels?.map((l) => l.part)
        for (let i = page.from; i <= page.to; i++) {
          const cue = piece.analysis.find((a) => a.to >= i)
          expect(ids).toEqual(
            piece.parts.map((p) => p.id).filter((id) => count === 4 || cue?.focus?.includes(id)),
          )
        }
        const start = data.measures[page.from - 1].startSec
        const end = data.measures[page.to - 1].endSec
        const seen = new Set([start, end])
        for (const n of data.notes) {
          if (!ids?.includes(n.part)) continue
          for (const head of n.glyphs) {
            if (start <= head.startSec && head.startSec < end) {
              seen.add(head.startSec)
              expect(page.svg.includes(`id="${head.id}"`)).toBe(true)
            }
          }
        }
        expect(page.anchors.map(([t]) => t)).toEqual([...seen].sort((a, b) => a - b))
        for (const [t, x] of page.anchors) expect(cursorAt(page, t)).toBeCloseTo(x, 7)
      }
      expect(next).toBe(66)
    }
  })

  it("rejects an unplayable wind chord and mismatched instrument families", () => {
    const source: Source = { notes: new Map(), timeline: [], numbers: new Map() }
    const fl = concert.data.notes.find((n) => n.part === "flute") as NoteEvent
    const upper = { ...fl, id: "upper", pitch: fl.pitch + 3 }
    for (const n of [fl, upper]) source.notes.set(n.id, { staff: 1, pitch: n.pitch, part: n.part })
    expect(() => playEnsemble([fl, upper], source)).toThrow(/Overlapping notes on a wind part/)
    const bad = structuredClone(piece)
    bad.parts[0].family = "strings"
    expect(() => perform(source, bad)).toThrow(/Unsupported strings instrument Flute/)
  })
})
