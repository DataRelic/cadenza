import { z } from "zod"

const label = z.string().trim().min(1)
// Credit links are assigned directly to anchors in the player.
const creditUrl = z.url({ protocol: /^https$/ })
const file = label.regex(/^[\w-]+\.[\w]+$/)
const index = z.int().positive()
const color = z.string().regex(/^#[\da-fA-F]{6}$/)
const family = z.enum(["keyboard", "strings", "woodwind", "brass", "percussion"])
const seat = z.strictObject({ name: label, parts: z.array(label).nonempty() })

export const pieceSchema = z.strictObject({
  title: label,
  composer: label,
  catalogue: label,
  collection: label,
  year: label,
  description: label,
  score: file,
  art: file,
  presentation: z.enum(["piano", "ensemble", "orchestra"]).optional(),
  /** Two rows of desks. A desk can include several printed parts. */
  seating: z.tuple([z.array(seat).nonempty(), z.array(seat).nonempty()]).optional(),
  scene: z
    .strictObject({
      accent: color,
      surface: color,
      shadow: color,
      focus: z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]),
      zoom: z.number().min(1).max(1.5).default(1),
      lookahead: z.number().min(1.5).max(8),
      atmosphere: z
        .enum(["dust", "fireflies", "rain", "petals", "reflections", "embers"])
        .default("dust"),
      /** Fixed light sources on the original artwork, in fractions of the image. */
      lights: z
        .array(
          z.strictObject({
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            radius: z.number().positive().max(1),
            color,
            family: family.optional(),
            kind: z.enum(["point", "arch", "wash", "jewel"]),
          }),
        )
        .optional(),
    })
    .optional(),
  parts: z
    .array(
      z.strictObject({
        id: label,
        instrument: label,
        family,
        /** Use an individual player where a string section is also available. */
        solo: z.boolean().optional(),
        pan: z.number().min(-1).max(1).optional(),
        balanceDb: z.number().min(-24).max(12).optional(),
        staves: z
          .array(
            z.strictObject({
              number: index,
              name: label,
              color,
              voices: z.array(index).optional(),
            }),
          )
          .nonempty(),
      }),
    )
    .nonempty(),
  credit: z.strictObject({
    edition: label,
    source: creditUrl,
    license: label,
    licenseUrl: creditUrl,
    changes: label.optional(),
  }),
  analysis: z
    .array(
      z.strictObject({
        from: index,
        to: index,
        /** A new division in the program, such as a written repeat. */
        heading: label.optional(),
        name: label,
        description: label,
        /** Two part IDs to keep in view on small screens. */
        focus: z.tuple([label, label]).optional(),
        /** The four staves in the orchestral listening score at full width. */
        staves: z.tuple([label, label, label, label]).optional(),
      }),
    )
    .nonempty(),
  performance: z.strictObject({
    tailSec: z.number().min(0).max(10),
    accent: z.array(z.number().min(-64).max(64)).nonempty(),
    rubatoMs: z.array(z.number().min(-50).max(50)).nonempty().default([0]),
    ensemble: z
      .strictObject({
        room: z.number().min(0).max(2),
        gainDb: z.number().min(-12).max(9),
        /** Alternating notes per second. Omit for short, fixed turns. */
        trillRate: z.number().min(4).max(14).optional(),
      })
      .optional(),
    piano: z
      .strictObject({
        lowerBalance: z.number().min(-30).max(30),
        melodyBoost: z.number().min(0).max(20),
        releaseSec: z.number().min(0.1).max(3),
        room: z.number().min(0).max(2),
        gainDb: z.number().min(0).max(9),
        // Inclusive measures and evenly spaced pedal changes per measure.
        pedal: z.array(z.tuple([index, index, index])),
      })
      .optional(),
    // Measure + fraction, local rate multiplier, MIDI velocity.
    phrasing: z
      .array(z.tuple([z.number().min(1), z.number().min(0.1).max(4), z.number().min(1).max(127)]))
      .nonempty(),
  }),
})

export type Piece = z.infer<typeof pieceSchema>
export type Part = Piece["parts"][number]

/** A single attack. Ties continue the sound while the visible head changes. */
export interface NoteEvent extends Pick<Part, "instrument" | "family"> {
  id: string
  part: string
  staff: number
  pitch: number
  /** Retain the printed pitch when the instrument sounds at another pitch. */
  writtenPitch?: number
  technique?: "pizzicato" | "stopped" | "roll"
  velocity: number
  /** Target dynamic of a continuous percussion roll. */
  endVelocity?: number
  measure: number
  startSec: number
  durSec: number
  /** Individual damper timing, including articulation and sustain pedal. */
  holdSec?: number
  /** Attacks sharing an ornament retain the same printed head. */
  stroke?: "slur" | "staccato" | "grace" | "trill" | "measured"
  glyphs: { id: string; startSec: number; endSec: number; printedStaff?: number }[]
}

export interface Measure {
  /** One-based position in the unfolded performance. */
  index: number
  /** Original printed number, which can recur. */
  number: string
  startSec: number
  endSec: number
}

export interface PerformanceData {
  notes: NoteEvent[]
  measures: Measure[]
  durationSec: number
}

export interface ScorePage {
  from: number
  to: number
  svg: string
  ratio: number
  /** Part labels aligned to the middle rule of each engraved staff. */
  labels?: { part: string; y: number }[]
  /** Seconds and engraved x, as a fraction of the viewBox width. */
  anchors: [number, number][]
}

export interface CatalogueEntry {
  slug: string
  durationSec: number
  piece: Piece
  events: string
  layouts: Record<number, string>
  audio: string
  artwork: string
  preview: string
}
