import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it } from "vitest"
import { pieceSchema } from "../src/model.ts"
import { cursorAt, frameAt } from "../src/music.ts"
import { ingest } from "../tools/engrave.ts"

const dir = "pieces/canon-in-d/"
const piece = pieceSchema.parse(JSON.parse(readFileSync(`${dir}piece.json`, "utf8")))

describe("Pachelbel, Canon in D", () => {
  let concert: Awaited<ReturnType<typeof ingest>>
  beforeAll(async () => {
    concert = await ingest(readFileSync(dir + piece.score, "utf8"), piece)
  }, 30000)

  it("plays the ground 28 times and brings in the three violins two bars apart", () => {
    const { notes, measures, durationSec } = concert.data
    expect(measures).toHaveLength(57)
    expect(notes).toHaveLength(1956)
    expect(new Set(notes.flatMap((note) => note.glyphs.map((g) => g.id))).size).toBe(1962)
    const parts = piece.parts.map(({ id }) => notes.filter((n) => n.part === id))
    expect(parts.map((part) => part.length)).toEqual([593, 577, 561, 225])
    const [first, second, third, bass] = parts
    const ground = [50, 45, 47, 42, 43, 38, 43, 45]
    expect(bass.map((n) => n.pitch)).toEqual([...Array(28).fill(ground).flat(), 50])
    // Fifty bars of identical material, with distinct endings after it.
    const theme = first.slice(0, 560).map((n) => [n.measure, n.pitch])
    for (const [i, line] of [first, second, third].entries()) {
      expect(line[0].startSec).toBe(measures[2 + 2 * i].startSec)
      expect(line.slice(0, 560).map((n) => [n.measure - 2 * i, n.pitch])).toEqual(theme)
      expect(line.filter((n) => n.glyphs.length > 1)).toHaveLength(2)
    }
    const last = frameAt(concert.data, measures[56].startSec)
    expect(last.active.map((n) => n.pitch)).toEqual([69, 78, 74, 50])
    expect(frameAt(concert.data, durationSec).heads).toEqual([])
  })

  it("keeps all 26 violin unisons independent, including after a seek", () => {
    const { notes } = concert.data
    let unisons = 0
    const seen = new Map<string, string>()
    for (const note of notes) {
      if (note.instrument !== "Violin") continue
      const key = `${note.pitch}/${note.startSec}`
      const other = seen.get(key)
      if (other) {
        const { active } = frameAt(concert.data, note.startSec)
        expect(active.filter((n) => n.pitch === note.pitch).map((n) => n.part)).toEqual([
          other,
          note.part,
        ])
        unisons++
      }
      seen.set(key, note.part)
    }
    expect(unisons).toBe(26)
  })

  it("gives dense runs more space and keeps every visible onset on the cursor", () => {
    const { pages, data } = concert
    expect(pages[4][0]).toMatchObject({ from: 1, to: 4 })
    expect(pages[4].find((p) => p.from === 21)?.to).toBe(22)
    expect(pages[2].find((p) => p.from === 21)?.to).toBe(21)
    expect(pages[4].at(-1)).toMatchObject({ from: 55, to: 57 })
    for (const count of [1, 2, 4]) {
      let next = 1
      for (const page of pages[count]) {
        expect(page.from).toBe(next)
        next = page.to + 1
        const partIds = page.labels?.map((l) => l.part)
        for (let i = page.from; i <= page.to; i++) {
          const focus = piece.analysis.find((s) => s.to >= i)?.focus
          expect(partIds).toEqual(
            piece.parts.map((p) => p.id).filter((id) => count === 4 || focus?.includes(id)),
          )
        }
        const t0 = data.measures[page.from - 1].startSec
        const t1 = data.measures[page.to - 1].endSec
        const times = data.notes
          .filter((n) => partIds?.includes(n.part))
          .flatMap((n) => n.glyphs.map((g) => g.startSec))
          .filter((t) => t >= t0 && t < t1)
        const anchors = [...new Set([t0, ...times, t1])].sort((a, b) => a - b)
        expect(page.anchors.map(([t]) => t)).toEqual(anchors)
        expect(
          page.anchors.every(
            ([t, x], i) => x > 0 && cursorAt(page, t) === x && (!i || x > page.anchors[i - 1][1]),
          ),
        ).toBe(true)
      }
      expect(next).toBe(58)
    }
  })
})
