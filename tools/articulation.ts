import assert from "node:assert/strict"
import type { NoteEvent } from "../src/model.ts"
import type { Source } from "./perform.ts"

/** Turn one notated gesture into attacks without moving the printed cursor
 * back to the same head on every subdivision. Every attack shares that ink. */
export function playEnsemble(
  notes: NoteEvent[],
  source: Source,
  trillRate?: number,
  orchestral = false,
) {
  const following = new Map<string, NoteEvent>()
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i]
    if (source.notes.get(n.id)?.grace) {
      // Give a grace placed on the beat a share of the following note.
      // Shorten the outgoing note when Verovio places a grace ahead of the beat.
      const main = following.get(n.part)
      assert(main && main.startSec > n.startSec, "Grace without a principal note")
      const share = Math.min(0.14, (main.startSec + main.durSec - n.startSec) * 0.3)
      const onset = n.startSec + share
      main.durSec = main.glyphs[main.glyphs.length - 1].endSec - onset
      main.startSec = main.glyphs[0].startSec = onset
      n.durSec = onset - n.startSec
      n.glyphs[0].endSec = onset
    } else {
      const next = following.get(n.part)
      if (next && source.notes.get(next.id)?.grace && n.startSec + n.durSec > next.startSec) {
        n.durSec = next.startSec - n.startSec
        n.glyphs[n.glyphs.length - 1].endSec = next.startSec
      }
    }
    following.set(n.part, n)
  }
  const attacks: NoteEvent[] = []
  const previous = new Map<string, NoteEvent>()
  for (const n of notes) {
    const info = source.notes.get(n.id)
    assert(info && n.durSec > 0)
    const last = previous.get(n.part)
    const gap = last ? n.startSec - (last.startSec + last.durSec) : Infinity
    previous.set(n.part, n)
    if (n.family === "woodwind") {
      assert(!info.strokes, "Measured bow strokes on a wind part")
      // Paired wind players in an orchestral score can share a chord stem.
      assert(
        gap >= -1e-6 ||
          (orchestral &&
            last?.startSec === n.startSec &&
            Math.abs(last.durSec - n.durSec) < 0.000001 &&
            last.pitch !== n.pitch),
        "Overlapping notes on a wind part",
      )
    }
    let count = info.strokes ?? 1
    let span = n.durSec
    if (info.trillPitch) {
      count = n.durSec < 0.16 ? 2 : 4
      if (trillRate) {
        // A preceding upper neighbour can begin the trill. Change pitch
        // immediately, then settle on the written note under a fermata.
        const prepared = last?.pitch === info.trillPitch && Math.abs(gap) < 0.002 ? 1 : 0
        if (info.fermata) span -= Math.min(0.58, span * 0.2)
        const pairs = Math.max(1, Math.round((span * trillRate - prepared) / 2))
        count = pairs * 2 + prepared
      }
    }
    if (count === 1) {
      if (info.grace) n.stroke = "grace"
      else if (info.staccato) n.stroke = "staccato"
      else if (info.slurred) n.stroke = "slur"
      attacks.push(n)
      continue
    }
    const durSec = span / count
    for (let i = 0; i < count; i++) {
      // Share the exact boundary between strokes, including at a seek.
      const startSec = n.startSec + i * durSec
      const endSec =
        i + 1 === count ? n.glyphs[n.glyphs.length - 1].endSec : n.startSec + (i + 1) * durSec
      attacks.push({
        ...n,
        id: `${n.id}-stroke${i + 1}`,
        startSec,
        durSec: endSec - startSec,
        pitch: info.trillPitch && (count - i) % 2 === 0 ? info.trillPitch : n.pitch,
        velocity: Math.max(1, n.velocity - (i % 2 === 1 ? 5 : 0)),
        stroke: info.strokes ? "measured" : "trill",
      })
    }
  }
  return attacks.sort((a, b) => a.startSec - b.startSec)
}
