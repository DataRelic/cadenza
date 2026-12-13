import { readFileSync } from "node:fs"
import { beforeAll, describe, expect, it } from "vitest"
import { pieceSchema } from "../src/model.ts"
import { cursorAt, frameAt } from "../src/music.ts"
import { ingest } from "../tools/engrave.ts"
import { perform } from "../tools/perform.ts"

const dir = "pieces/eine-kleine-nachtmusik/"
const piece = pieceSchema.parse(JSON.parse(readFileSync(`${dir}piece.json`, "utf8")))
const parts = piece.parts.map((p) => p.id)
const raw = readFileSync(dir + piece.score, "utf8")

describe("Mozart K. 525, I. Allegro", () => {
  let concert: Awaited<ReturnType<typeof ingest>>
  beforeAll(async () => {
    concert = await ingest(raw, piece, [4, 2])
  }, 60000)
  it("plays both written repeats without collapsing any violin unisons", () => {
    const { notes, measures, durationSec } = concert.data
    expect(measures.map((m) => Number(m.number))).toEqual(
      [
        [1, 55],
        [1, 55],
        [56, 137],
        [56, 137],
      ].flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)),
    )
    expect(durationSec).toBeCloseTo(494.743435, 5)
    expect(notes).toHaveLength(7472)
    expect(new Set(notes.map((n) => n.id)).size).toBe(notes.length)
    expect(new Set(notes.flatMap((n) => n.glyphs.map((g) => g.id))).size).toBe(5936)
    expect(notes.filter((n) => n.glyphs.length > 1)).toHaveLength(26)
    expect(
      notes.every(
        (n, i) =>
          n.family === "strings" &&
          n.staff === 1 &&
          n.durSec > 0 &&
          (!i || notes[i - 1].startSec <= n.startSec),
      ),
    ).toBe(true)
    expect(parts.map((part) => notes.filter((n) => n.part === part).length)).toEqual([
      1962, 2430, 1884, 1196,
    ])
    for (const i of [0, 55]) {
      const { heads, active } = frameAt(concert.data, measures[i].startSec)
      expect(heads).toHaveLength(8)
      expect(active.map((n) => n.pitch)).toEqual([62, 71, 79, 62, 71, 79, 67, 55])
      expect(new Set(active.map((n) => n.part))).toEqual(new Set(parts))
    }
    expect(frameAt(concert.data, durationSec).active).toEqual([])
  })
  it("passes the pulse from the seconds to the viola before the violin duet", () => {
    const { notes } = concert.data
    const inBar = (m: number) => notes.filter((n) => n.measure === m)
    expect(notes.filter((n) => n.measure <= 14)).toHaveLength(421)
    const seconds = inBar(5).filter((n) => n.part === "violin2")
    expect(seconds).toHaveLength(32)
    expect(new Set(seconds.map((n) => n.startSec)).size).toBe(16)
    expect(new Set(seconds.map((n) => n.glyphs[0].id)).size).toBe(12)
    expect(
      inBar(9)
        .filter((n) => n.stroke === "measured")
        .map((n) => n.part),
    ).toEqual(Array(16).fill("viola"))
    expect([...new Set(inBar(11).map((n) => n.part))]).toEqual(["violin1", "violin2"])
    expect(new Set(inBar(12).map((n) => n.part))).toEqual(new Set(parts))
    expect(notes.filter((n) => n.stroke === "grace")).toHaveLength(32)
    expect(notes.filter((n) => n.stroke === "trill")).toHaveLength(376)
  })
  it("highlights one head through successive bow changes, including at a seek", () => {
    const data = concert.data
    const measured = data.notes.find((n) => n.stroke === "measured")
    const strokes = data.notes.filter((n) => n.glyphs[0].id === measured?.glyphs[0].id)
    expect(strokes).toHaveLength(4)
    const head = strokes[0].glyphs[0]
    const page = concert.pages[4][1]
    let x = 0
    for (const n of strokes) {
      const frame = frameAt(data, n.startSec)
      expect(frame.active).toContain(n)
      expect(frame.heads.filter((id) => id === head.id)).toHaveLength(1)
      const next = cursorAt(page, n.startSec)
      expect(next).toBeGreaterThan(x)
      x = next
    }
    expect(frameAt(data, head.endSec).heads).not.toContain(head.id)
    const held = data.notes.find((n) => n.glyphs.length > 1)
    if (!held) throw new Error("Missing tie")
    const continuation = frameAt(data, held.glyphs[1].startSec)
    expect(continuation.active).toContain(held)
    expect(continuation.heads).toContain(held.glyphs[1].id)
    expect(continuation.heads).not.toContain(held.glyphs[0].id)
  })
  it("engraves named parts in score order and turns at repeat or focus boundaries", () => {
    const { data, pages } = concert
    expect(pages[4]).toHaveLength(70)
    for (const count of [2, 4]) {
      let first = 1
      for (const page of pages[count]) {
        expect(page.from).toBe(first)
        expect(page.to - page.from).toBeLessThan(count)
        const labels = page.labels ?? []
        expect(labels).toHaveLength(count)
        expect(labels.every(({ y }, i) => y < 1 && y > (labels[i - 1]?.y ?? 0))).toBe(true)
        const start = data.measures[first - 1]
        expect(Number(data.measures[page.to - 1].number) - Number(start.number)).toBe(page.to - first)
        for (let i = page.from; i <= page.to; i++) {
          const pair = piece.analysis.find((a) => a.to >= i)?.focus
          expect(labels.map((l) => l.part)).toEqual(
            count === 4 ? parts : parts.filter((id) => pair?.includes(id)),
          )
        }
        expect(page.anchors[0][0]).toBe(start.startSec)
        expect(page.anchors.at(-1)).toEqual([data.measures[page.to - 1].endSec, 1])
        expect(
          page.anchors.every(
            ([t, x], i) => x > 0 && (!i || (t > page.anchors[i - 1][0] && x >= page.anchors[i - 1][1])),
          ),
        ).toBe(true)
        const match = page.svg.match(/class="mNum autogenerated"><text y="(-?\d+)"/)
        if (match)
          expect(
            Number(match[1]) + Number(page.svg.match(/viewBox="0 -(\d+)/)?.[1] ?? 0),
          ).toBeGreaterThanOrEqual(320)
        first = page.to + 1
      }
      expect(first).toBe(data.measures.length + 1)
    }
  })
  it("rejects duplicated or unavailable parts in compact score cues", () => {
    for (const id of ["violin1", "unknown"]) {
      const bad = structuredClone(piece)
      bad.analysis[0].focus = ["violin1", id]
      expect(() =>
        perform(
          { timeline: [{ measureOn: "m", tstamp: 0, qstamp: 0 }], notes: new Map(), numbers: new Map() },
          bad,
        ),
      ).toThrow(/distinct focus/)
    }
  })
})
