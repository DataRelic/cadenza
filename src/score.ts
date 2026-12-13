import type { Measure, Part, Piece, ScorePage } from "./model.ts"
import { cursorAt, type Frame } from "./music.ts"

export function addInstrument(label: HTMLElement, instrument: string) {
  const id = `instrument-${instrument.toLowerCase().replaceAll(" ", "-")}`
  if (!document.getElementById(id)) return
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  const use = document.createElementNS(svg.namespaceURI, "use")
  use.setAttribute("href", `#${id}`)
  svg.append(use)
  label.prepend(svg)
}

export function layoutFor(width: number, height: number, presentation?: Piece["presentation"]) {
  if (width < 610 && height > width) return 1
  if ((presentation === "ensemble" || presentation === "orchestra") && (width < 970 || height <= 580))
    return 2
  if (width < 1060 && height > width * 0.72) return 2
  return 4
}

export async function readJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Cannot load ${url}`)
  return response.json()
}

export class Score {
  private cache = new Map<number, Promise<ScorePage[]>>()
  private pages: ScorePage[] = []
  private layout = 0
  private page?: ScorePage
  private box: HTMLElement
  private notation: HTMLElement
  private cursor: HTMLElement
  private urls: Record<number, string>
  private heads: Element[] = []
  private highlighted: string[] = []
  private parts: Part[]
  private labels: HTMLElement

  constructor(box: HTMLElement, urls: Record<number, string>, parts: Part[]) {
    this.box = box
    this.notation = box.querySelector("#notation") as HTMLElement
    this.cursor = box.querySelector("#cursor") as HTMLElement
    this.parts = parts
    this.labels = box.querySelector("#part-labels") as HTMLElement
    this.urls = urls
  }

  async load(count: number, signal?: AbortSignal) {
    this.layout = count
    let work = this.cache.get(count)
    if (!work) {
      work = readJson<ScorePage[]>(this.urls[count], signal)
      this.cache.set(count, work)
    }
    try {
      const pages = await work
      if (this.layout === count) this.pages = pages
    } catch (error) {
      this.cache.delete(count)
      throw error
    }
  }

  draw(frame: Frame, measures: Measure[]) {
    const page = this.pages.find((p) => p.to >= frame.measure.index)
    if (!page) return
    if (page !== this.page) {
      this.page = page
      // Only local, build-time Verovio output enters this node.
      this.notation.innerHTML = page.svg
      const names: string[] = []
      this.labels.replaceChildren(
        ...(page.labels ?? []).map(({ part, y }) => {
          const label = document.createElement("span")
          const player = this.parts.find((p) => p.id === part)
          if (player) {
            const staff = player.staves[0]
            names.push(staff.name)
            label.textContent = staff.name
            label.style.setProperty("--tone", staff.color)
            addInstrument(label, player.instrument)
          }
          label.style.top = `${y * 100}%`
          return label
        }),
      )
      // Both hands share a single instrument, centered beside the brace.
      if (!page.labels && this.parts.length === 1) {
        names.push(this.parts[0].instrument)
        addInstrument(this.labels, this.parts[0].instrument)
      }
      this.box.style.setProperty("--ratio", String(page.ratio))
      this.box.dataset.from = String(page.from)
      this.box.dataset.to = String(page.to)
      this.notation.setAttribute("role", "img")
      const first = measures[page.from - 1].number
      const last = measures[page.to - 1].number
      this.notation.setAttribute(
        "aria-label",
        (page.from === page.to ? `Measure ${first}` : `Measures ${first} to ${last}`) +
          (names.length ? ` · ${names.join(", ")}` : ""),
      )
      this.heads = []
      this.highlighted = []
    }
    if (
      this.highlighted.length !== frame.heads.length ||
      this.highlighted.some((id, i) => id !== frame.heads[i])
    ) {
      for (const node of this.heads) node.classList.remove("sounding")
      this.highlighted = frame.heads
      this.heads = frame.heads.flatMap((id) => document.getElementById(id) ?? [])
      for (const node of this.heads) node.classList.add("sounding")
    }
    // Measure against the engraved system, even when it is narrower than
    // the paper. A transform keeps the moving cursor out of score layout.
    const position = cursorAt(page, frame.time) * 100
    this.cursor.style.transform = `translateX(calc(${position}cqw - 50%))`
  }
}
