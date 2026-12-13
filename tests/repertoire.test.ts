import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { pieceSchema } from "../src/model.ts"
import { frameAt } from "../src/music.ts"
import editions from "../tools/editions/sources.json"
import { ingest } from "../tools/engrave.ts"
import { perform } from "../tools/perform.ts"

const catalog: string[] = JSON.parse(readFileSync("pieces/catalog.json", "utf8"))
function manifest(slug: string) {
  return pieceSchema.parse(JSON.parse(readFileSync(`pieces/${slug}/piece.json`, "utf8")))
}

describe("the piano collection", () => {
  it("registers the Prelude and each edition once", () => {
    expect(catalog).toContain("bwv-846")
    expect(new Set(catalog).size).toBe(catalog.length)
    for (const { slug } of editions) expect(catalog).toContain(slug)
  })
  it.each(editions)(
    "plays all $bars measures of $title from the converted edition",
    async (edition) => {
      const { slug } = edition
      const piece = manifest(slug)
      const raw = readFileSync(`pieces/${slug}/${piece.score}`, "utf8")
      const { data, pages } = await ingest(raw, piece, [4])
      const { measures, notes, durationSec } = data
      expect(measures).toHaveLength(edition.bars)
      expect(notes).toHaveLength(edition.attacks)
      expect(
        notes.every(
          (n, i) => (!i || notes[i - 1].startSec <= n.startSec) && n.durSec > 0 && (n.holdSec ?? 0) > 0,
        ),
      ).toBe(true)
      const unique = new Set(notes.map((n) => `${n.part}/${n.pitch}/${n.startSec}`))
      expect(unique.size).toBe(edition.attacks)
      const glyphs = notes.flatMap((note) => note.glyphs)
      expect(glyphs).toHaveLength(edition.notes)
      expect(new Set(glyphs.map((g) => g.id)).size).toBe(edition.notes)
      expect(pages[4].some((p) => p.svg.includes('class="slur"'))).toBe(true)
      expect(pages[4].every((p) => p.anchors[0][1] > 0 && p.anchors.at(-1)?.[1] === 1)).toBe(true)
      expect(notes.some((n) => n.glyphs.some((g) => g.printedStaff && g.printedStaff !== n.staff))).toBe(
        true,
      )
      expect(frameAt(data, durationSec).active).toEqual([])
      for (const passage of piece.analysis) {
        const t = measures[passage.from - 1].startSec
        expect(frameAt(data, t).measure.index).toBe(passage.from)
      }
      if (slug === "gymnopedie-no-1") {
        expect(notes.slice(0, 4).map((n) => n.staff)).toEqual([2, 2, 2, 2])
        const ending = (m: number) => notes.filter((n) => n.measure === m).map((n) => n.pitch)
        expect(ending(39)).toEqual([62, 66, 69, 74, 38, 45, 50])
        expect(ending(78)).toEqual([62, 65, 69, 74, 38, 45, 50])
        const held = notes.find((n) => n.staff === 1 && n.measure === 9)
        expect(held?.glyphs).toHaveLength(4)
        expect(frameAt(data, measures[11].startSec).heads).toContain(held?.glyphs[3].id)
      } else if (slug === "revolutionary-etude") {
        expect(frameAt(data, 0).active.map((n) => n.pitch)).toEqual([71, 74, 77, 79, 83])
        expect(notes.slice(-6).map((n) => n.pitch)).toEqual([48, 52, 55, 60, 24, 36])
        expect(notes.some((n) => (n.holdSec ?? 0) > n.durSec + 0.1)).toBe(true)
        expect(notes.some((n) => (n.holdSec ?? 0) < n.durSec * 0.5)).toBe(true)
      } else if (slug === "clair-de-lune") {
        expect(frameAt(data, 0).heads).toEqual([])
        const opening = frameAt(data, notes[0].startSec)
        expect(opening.active.map((n) => [n.pitch, n.staff])).toEqual([
          [65, 2],
          [68, 2],
        ])
        expect(opening.heads).toHaveLength(4)
        expect(notes.some((n) => n.measure === 18 && n.pitch === 87 && n.durSec < 0.05)).toBe(true)
        const ending = notes.filter((n) => n.measure === 72)
        expect(ending.map((n) => n.pitch)).toEqual([61, 68, 73, 77, 80, 85, 89, 92])
        expect(new Set(ending.map((n) => n.startSec)).size).toBe(8)
      }
    },
    30000,
  )

  it("rejects ambiguous assignment of a voice to two hands", () => {
    const piece = manifest(editions[0].slug)
    piece.parts[0].staves[1].voices = [1]
    expect(() => perform({ notes: new Map(), numbers: new Map(), timeline: [] }, piece)).toThrow(
      /Duplicate voice/,
    )
  })
})
