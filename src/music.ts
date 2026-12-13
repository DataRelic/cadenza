import type { Measure, NoteEvent, PerformanceData, ScorePage } from "./model.ts"

export interface Key {
  pitch: number
  black: boolean
  x: number
  width: number
  center: number
}

export const BLACK = [1, 3, 6, 8, 10]
export const FIRST_KEY = 21
export const LAST_KEY = 108

/** A0 through C8. The sharp between two white keys sits at their shared edge. */
export function pianoKeys(width: number): Key[] {
  const whiteWidth = width / 52
  let whites = 0
  return Array.from({ length: LAST_KEY - FIRST_KEY + 1 }, (_, i) => {
    const pitch = FIRST_KEY + i
    const black = BLACK.includes(pitch % 12)
    const center = whiteWidth * (black ? whites : whites++ + 0.5)
    const span = whiteWidth * (black ? 0.615 : 1)
    return { pitch, black, center, x: center - span / 2, width: span }
  })
}

/** Monotone lookup, also defined during the final reverb tail. */
export function measureAt(measures: Measure[], time: number) {
  return measures.findLast((m) => m.startSec <= time) ?? measures[0]
}

export function cursorAt(page: ScorePage, t: number) {
  const { anchors } = page
  const next = anchors.findIndex((a) => a[0] > t)
  if (next === 0) return anchors[0][1]
  if (next === -1) return anchors[anchors.length - 1][1]
  const [t0, x0] = anchors[next - 1]
  const [t1, x1] = anchors[next]
  return x0 + ((x1 - x0) * (t - t0)) / (t1 - t0)
}

export interface Frame {
  time: number
  measure: Measure
  active: NoteEvent[]
  visible: NoteEvent[]
  heads: string[]
}

export const LOOKAHEAD = 3.65
export const AFTERGLOW = 0.85

/** Recreate any frame directly, including particles and tied noteheads. */
export function frameAt(data: PerformanceData, time: number, lookahead = LOOKAHEAD): Frame {
  const active: NoteEvent[] = []
  const visible: NoteEvent[] = []
  const heads: string[] = []
  for (const n of data.notes) {
    if (n.startSec > time + lookahead) break
    if (n.startSec + n.durSec < time - AFTERGLOW) continue
    visible.push(n)
    if (time >= n.startSec && time < n.startSec + n.durSec) {
      active.push(n)
      for (const glyph of n.glyphs) {
        if (glyph.startSec <= time && time < glyph.endSec) heads.push(glyph.id)
      }
    }
  }
  return { time, measure: measureAt(data.measures, time), active, visible, heads }
}
