import assert from "node:assert/strict"
import { DOMParser, type Element, XMLSerializer } from "@xmldom/xmldom"
import { VerovioToolkit } from "verovio/esm"
import createModule from "verovio/wasm"
import type { PerformanceData, Piece, ScorePage } from "../src/model.ts"
import { perform, type Source, type SourceNote } from "./perform.ts"

const xml = new DOMParser()
const serialize = new XMLSerializer()
const leftMargin = 35
const id = (node: Element) => node.getAttribute("xml:id") ?? ""
const children = (node: Element, tag: string) => Array.from(node.getElementsByTagName(tag))

interface Marks {
  trills: Map<string, number>
  pizzicato: Set<string>
}

function prepare(raw: string, parts?: string[], marks?: Marks) {
  const doc = xml.parseFromString(raw, "application/xml")
  if (doc.documentElement?.tagName !== "score-partwise") return raw
  if (parts) {
    for (const tag of ["part", "score-part"]) {
      for (const part of children(doc.documentElement, tag)) {
        if (!parts.includes(part.getAttribute("id") ?? "")) part.parentNode?.removeChild(part)
      }
    }
  }
  // These two performance details do not survive the MusicXML to MEI conversion.
  if (marks) {
    for (const n of children(doc.documentElement, "note")) {
      const key = n.getAttribute("id") ?? ""
      if (n.getAttribute("pizzicato") === "yes") marks.pizzicato.add(key)
      const mark = children(n, "trill-mark")[0]
      if (mark) marks.trills.set(key, mark.getAttribute("trill-step") === "half" ? 1 : 2)
    }
  }
  // The listening view has a separate heading. Keep tempo playback data,
  // suppress the duplicate part name and the printed metronome.
  for (const name of Array.from(doc.getElementsByTagName("part-name"))) name.textContent = ""
  for (const metronome of Array.from(doc.getElementsByTagName("metronome"))) {
    if (
      metronome.parentElement?.parentElement?.getElementsByTagName("sound")[0]?.hasAttribute("tempo")
    ) {
      metronome.parentNode?.replaceChild(doc.createElement("words"), metronome)
    }
  }
  return serialize.serializeToString(doc)
}

function readScore(tool: VerovioToolkit, piece: Piece, ink: Marks): Source {
  const timeline = tool.renderToTimemap({ includeMeasures: true, includeRests: true })
  const mei = xml.parseFromString(tool.getMEI({}), "application/xml")
  const numbers = new Map<string, string>()
  const notes = new Map<string, SourceNote>()
  const orchestral = piece.presentation === "orchestra"
  const ensemble = piece.presentation === "ensemble" || orchestral
  const definitions = new Map(
    Array.from(mei.getElementsByTagName("staffDef")).map((s) => [Number(s.getAttribute("n")), s]),
  )
  if (ensemble) {
    assert(
      orchestral ||
        Array.from(definitions.values()).every((staff) => !Number(staff.getAttribute("trans.semi"))),
      "Expected concert-pitch ensemble parts",
    )
    assert.deepEqual(
      Array.from(definitions.values(), id),
      piece.parts.map((p) => p.id),
      "Part order or ID differs from score",
    )
  }
  const starts = new Set<string>()
  const ends = new Set<string>()
  const linked = new Set<number>()
  for (const slur of Array.from(mei.getElementsByTagName("slur"))) {
    starts.add(slur.getAttribute("startid")?.slice(1) ?? "")
    ends.add(slur.getAttribute("endid")?.slice(1) ?? "")
  }
  for (const measure of Array.from(mei.getElementsByTagName("measure"))) {
    numbers.set(id(measure), measure.getAttribute("n") || String(numbers.size + 1))
    for (const staff of children(measure, "staff")) {
      const printed = Number(staff.getAttribute("n"))
      const definition = definitions.get(printed)
      assert(definition, "Missing staff definition")
      const transpose = Number(definition.getAttribute("trans.semi"))
      for (const layer of children(staff, "layer")) {
        for (const note of children(layer, "note")) {
          const writtenPitch = tool.getMIDIValuesForElement(id(note)).pitch
          const pitch = writtenPitch + transpose
          assert(
            Number.isInteger(pitch) &&
              (ensemble ? pitch >= 0 && pitch <= 127 : pitch >= 21 && pitch <= 108),
            `Pitch outside instrument range for ${id(note)}`,
          )
          const chord = note.parentElement?.tagName === "chord" ? note.parentElement : note
          const marks = children(chord, "artic").map((mark) => mark.getAttribute("artic"))
          const info: SourceNote = {
            pitch,
            ...(transpose ? { writtenPitch } : {}),
            staff: ensemble ? 1 : printed,
            voice: Number(layer.getAttribute("n")),
            accented: marks.includes("acc"),
            staccato: marks.includes("stacc"),
            velocity: Number(note.getAttribute("vel")) || undefined,
          }
          if (ensemble) {
            info.part = id(definition)
            const key = note.getAttribute("corresp")?.slice(1) || id(note)
            if (ink.pizzicato.has(key)) info.technique = "pizzicato"
            if (marks.includes("stop")) info.technique = "stopped"
            info.grace = note.hasAttribute("grace")
            // A wind slur tongues its first note and connects the others
            // in one breath. String slurs span the whole bow.
            const wind = piece.parts[printed - 1].family === "woodwind"
            // MusicXML attaches a chord slur to its first note. Carry the
            // same attack to all chord tones and close on the last one.
            const tones = !orchestral || chord === note ? [note] : children(chord, "note")
            const gesture = id(tones[0])
            const continuing = linked.has(printed) && (!orchestral || !starts.has(gesture))
            if (starts.has(gesture)) linked.add(printed)
            info.slurred = wind ? continuing : linked.has(printed)
            if (ends.has(gesture) && tones.at(-1) === note) linked.delete(printed)
            if (
              chord.parentElement?.tagName === "bTrem" &&
              piece.parts[printed - 1].family === "percussion"
            ) {
              info.technique = "roll"
            } else if (chord.parentElement?.tagName === "bTrem") {
              const slashes = parseInt(chord.getAttribute("stem.mod") ?? "", 10)
              info.strokes =
                (Number(chord.getAttribute("dur.ppq")) / Number(definition.getAttribute("ppq"))) *
                2 ** slashes
              assert(
                Number.isInteger(info.strokes) && info.strokes > 1,
                "Unmeasured tremolo requires an interpretation",
              )
            }
            const step = ink.trills.get(key)
            if (step) info.trillPitch = pitch + step
          }
          notes.set(id(note), info)
        }
      }
    }
  }
  for (const mark of Array.from(mei.getElementsByTagName("fermata"))) {
    const note = notes.get(mark.getAttribute("startid")?.slice(1) ?? "")
    if (note) note.fermata = true
  }
  for (const tie of Array.from(mei.getElementsByTagName("tie"))) {
    const end = notes.get(tie.getAttribute("endid")?.slice(1) ?? "")
    const start = tie.getAttribute("startid")?.slice(1)
    assert(end && start, "Unsupported open tie")
    end.tiedFrom = start
  }
  return { timeline, numbers, notes }
}

function system(tool: VerovioToolkit, from: number, to: number, spacingLinear: number) {
  tool.setOptions({ spacingLinear })
  assert(tool.select({ measureRange: `${from}-${to}` }))
  tool.redoLayout()
  const svg = xml.parseFromString(tool.renderToSVG(1), "image/svg+xml")
  const content = svg.getElementsByClassName("definition-scale")[0]
  const [, , width, height] = (content.getAttribute("viewBox") ?? "").split(" ").map(Number)
  assert(width && height, "Engraving without dimensions")
  return { svg, content, width, height, ratio: width / height }
}

function engravePage(
  tool: VerovioToolkit,
  data: PerformanceData,
  from: number,
  to: number,
  parts?: string[],
  wide = false,
): ScorePage {
  const count = to - from + 1
  const density = data.notes.filter((n) => n.measure >= from && n.measure <= to).length
  const spacing = parts ? 0.37 : Math.min(0.52, 0.24 * Math.max(1, (count * 16) / Math.max(1, density)))
  let page = system(tool, from, to, spacing)
  // Dense chords can occupy just a few columns. Use the actual engraving
  // to rebalance very narrow or wide systems before measuring the heads.
  const target =
    wide && count < 4
      ? 3.72
      : parts
        ? parts.length === 2
          ? 0.82 + 1.3 * count
          : 0.48 + 0.88 * count
        : 0.56 + 1.3 * count
  if (page.ratio < 0.88 * target || page.ratio > 1.22 * target) {
    const adjusted = (spacing * (target - 0.8)) / Math.max(0.1, page.ratio - 0.8)
    page = system(tool, from, to, Math.min(wide ? 0.88 : 0.7, Math.max(0.19, adjusted)))
  }
  const { svg, content, width } = page
  // Verovio can put the measure number's baseline only 52 units below
  // the top edge of its nested SVG, clipping most of the numeral. Open
  // up just that system's viewBox and apply the same shift to its labels.
  const number = parts && svg.getElementsByClassName("mNum")[0]?.getElementsByTagName("text")[0]
  const top = number ? Math.max(0, 320 - Number(number.getAttribute("y"))) : 0
  const height = page.height + top
  if (top) content.setAttribute("viewBox", `0 ${-top} ${width} ${height}`)
  svg.documentElement?.setAttribute("preserveAspectRatio", "none")
  content.setAttribute("preserveAspectRatio", "none")
  content.setAttribute("color", "inherit")
  content.setAttribute("fill", "currentColor")
  const positions = new Map<string, number>()
  // The actual middle rules can move between systems to accommodate
  // ledger lines and dynamics. Place the part names at their measured y.
  const staves = Array.from(svg.getElementsByClassName("staff")).filter(
    (staff) => staff.getAttribute("class") === "staff",
  )
  const labels = parts?.map((part, i) => {
    const middle = children(staves[i], "path")[2]
    const y = (top + Number(middle.getAttribute("d")?.split(" ")[1])) / height
    assert(y > 0 && y < 1, "Missing middle staff line")
    return { part, y }
  })
  let firstRest = Infinity
  for (const box of Array.from(svg.getElementsByClassName("bounding-box"))) {
    const classes = box.getAttribute("class") ?? ""
    if (classes.includes("note ") || classes.includes("rest ")) {
      const rect = box.getElementsByTagName("rect")[0]
      if (rect) {
        const x =
          (10 * leftMargin + Number(rect.getAttribute("x")) + Number(rect.getAttribute("width")) / 2) /
          width
        if (classes.includes("rest ")) firstRest = Math.min(x, firstRest)
        else positions.set((box.getAttribute("id") ?? "").slice(5), x)
      }
    }
    box.parentNode?.removeChild(box)
  }
  // Pin each attack or tie continuation to the center of the actual
  // Verovio notehead. Interpolate through the resulting nonuniform spacing.
  const start = data.measures[from - 1].startSec
  const end = data.measures[to - 1].endSec
  const xByTime = new Map<number, number>()
  for (const note of data.notes) {
    if (parts && !parts.includes(note.part)) continue
    for (const head of note.glyphs) {
      if (head.startSec < start || head.startSec >= end) continue
      const x = positions.get(head.id)
      assert(x && x < 1, `Missing or invalid engraved head ${head.id} in ${from}–${to}`)
      xByTime.set(head.startSec, Math.min(x, xByTime.get(head.startSec) ?? 1))
    }
  }
  const anchors = [...xByTime.entries()].sort(([a], [b]) => a - b)
  // Start at the written rest, past the brace, clefs and key signature.
  if (anchors[0]?.[0] !== start)
    anchors.unshift([start, firstRest < (anchors[0]?.[1] ?? 1) ? firstRest : 0])
  // A rolled chord may superimpose several heads in one column.
  for (let i = 1; i < anchors.length; i++) anchors[i][1] = Math.max(anchors[i - 1][1], anchors[i][1])
  anchors.push([end, 1])
  return {
    from,
    to,
    svg: serialize.serializeToString(svg),
    ratio: width / height,
    anchors,
    ...(labels ? { labels } : {}),
  }
}

// Each compact system is engraved from the selected parts of the same XML.
// Group requests by pairing so Verovio only imports each combination once.
function ensemblePages(
  tool: VerovioToolkit,
  raw: string,
  piece: Piece,
  data: PerformanceData,
  layouts: number[],
) {
  const all = piece.parts.map((p) => p.id)
  const jobs = new Map<
    string,
    { parts: string[]; ranges: { from: number; to: number; count: number }[] }
  >()
  const pages: Record<number, ScorePage[]> = {}
  const focus = (index: number, count: number) => {
    const cue = piece.analysis.find((s) => s.to >= index)
    if (count === 4 && piece.presentation !== "orchestra") return all
    const selected = count === 4 ? cue?.staves : cue?.focus
    // Filtering the source keeps staves in score order, even if a cue
    // specifies the featured low voice first.
    return all.filter((id) => selected?.includes(id))
  }
  for (const count of layouts) {
    pages[count] = []
    for (let i = 1; i <= data.measures.length; ) {
      const parts = focus(i, count)
      assert(parts.length >= 2, "Ensemble system needs at least two parts")
      let end = i
      while (end < i + count - 1 && end < data.measures.length) {
        const next = data.measures[end]
        if (Number(next.number) !== Number(data.measures[end - 1].number) + 1) break
        if (focus(end + 1, count).some((part, i) => part !== parts[i])) break
        end++
      }
      // Share five remaining bars between two systems so the final chord
      // stays on the page with its approach. Keep written jumps intact.
      if (
        count === 4 &&
        end === i + 3 &&
        end < data.measures.length &&
        (end + 1 === data.measures.length ||
          (piece.presentation === "orchestra" &&
            focus(end + 1, count).every((part, i) => parts[i] === part) &&
            focus(end + 2, count).some((part, i) => parts[i] !== part))) &&
        Number(data.measures[end].number) === Number(data.measures[end - 1].number) + 1
      )
        end = i + (piece.presentation === "orchestra" ? 2 : 1)
      const key = JSON.stringify(parts)
      if (!jobs.has(key)) jobs.set(key, { parts, ranges: [] })
      jobs.get(key)?.ranges.push({ from: i, to: end, count })
      i = end + 1
    }
  }
  for (const { parts, ranges } of jobs.values()) {
    assert(tool.loadData(prepare(raw, parts)), "Unable to engrave ensemble parts")
    for (const { from, to, count } of ranges) {
      const wide = piece.presentation === "orchestra" && count === 4
      const page = engravePage(tool, data, from, to, parts, wide)
      // Budget roughly 15 px per printed position on a 1200 px system.
      // Chords and repeated bows on one head share a cursor anchor.
      if (from < to && page.anchors.length - 1 > 20 * count) {
        const mid = Math.floor((from + to) / 2)
        pages[count].push(
          engravePage(tool, data, from, mid, parts, wide),
          engravePage(tool, data, mid + 1, to, parts, wide),
        )
      } else pages[count].push(page)
    }
  }
  for (const list of Object.values(pages)) list.sort((a, b) => a.from - b.from)
  return pages
}

export async function ingest(raw: string, piece: Piece, layouts = [1, 2, 4]) {
  const tool = new VerovioToolkit(await createModule())
  const ensemble = piece.presentation === "ensemble" || piece.presentation === "orchestra"
  try {
    tool.setOptions({
      breaks: "none",
      adjustPageHeight: true,
      header: "none",
      footer: "none",
      pageMarginBottom: 0,
      pageMarginLeft: leftMargin,
      pageMarginTop: 0,
      pageMarginRight: 3,
      svgViewBox: true,
      svgFormatRaw: true,
      svgBoundingBoxes: true,
      smuflTextFont: "none",
      xmlIdSeed: 42,
      expandAlways: true,
      spacingLinear: 0.23,
      spacingNonLinear: 0.6,
      spacingStaff: ensemble ? 8 : 10,
      mnumInterval: 0,
    })
    const marks: Marks = { trills: new Map(), pizzicato: new Set() }
    assert(
      tool.loadData(prepare(raw, undefined, ensemble ? marks : undefined)),
      "Verovio could not open the score",
    )
    const data = perform(readScore(tool, piece, marks), piece)
    if (ensemble) return { data, pages: ensemblePages(tool, raw, piece, data, layouts) }
    const pages: Record<number, ScorePage[]> = {}
    for (const count of layouts) {
      pages[count] = []
      for (let i = 1; i <= data.measures.length; i += count) {
        pages[count].push(engravePage(tool, data, i, Math.min(i + count - 1, data.measures.length)))
      }
    }
    return { data, pages }
  } finally {
    tool.destroy()
  }
}
