import type { Status } from "./audio.ts"
import type { CatalogueEntry } from "./model.ts"
import { element, showText, timecode } from "./ui.ts"

export function repertoire(
  entries: CatalogueEntry[],
  choose: (entry: CatalogueEntry) => void,
  cancel: () => void,
) {
  const button = element("browse")
  const home = element("home")
  const note = element("listening-note")
  const filters = element("filters").querySelectorAll<HTMLButtonElement>("button")
  const dialog = element<HTMLDialogElement>("library")
  const grid = element("works")
  const notice = dialog.querySelector(".library-message") as HTMLElement
  const template = element<HTMLTemplateElement>("work-card")
  const summary = (works: CatalogueEntry[]) => {
    const length = works.reduce((sum, work) => sum + work.durationSec, 0)
    return works.length === 1
      ? `1 work · ${timecode(length)}`
      : `${works.length} works · ${Math.round(length / 60)} min`
  }
  showText("library-count", summary(entries))
  button.hidden = entries.length < 2
  // Give the latest ensemble a panoramic sleeve above the paired works
  // when the catalogue has an odd number of entries.
  const isEnsemble = (entry: CatalogueEntry) =>
    entry.piece.presentation === "ensemble" || entry.piece.presentation === "orchestra"
  const ensembles = entries.filter(isEnsemble)
  const feature = entries.length % 2 ? ensembles.pop() : undefined
  const ordered = [...ensembles.reverse(), ...entries.filter((entry) => !isEnsemble(entry))]
  if (feature) ordered.unshift(feature)
  grid.classList.toggle("compact", entries.length > 4)
  grid.classList.toggle("paired", entries.length === 8)
  grid.classList.toggle("triples", entries.length > 6 && (entries.length - (feature ? 1 : 0)) % 3 === 0)
  grid.style.setProperty("--work-count", String(entries.length))
  const cards = ordered.map((entry) => {
    const { piece } = entry
    const card = template.content.firstElementChild?.cloneNode(true) as HTMLButtonElement
    card.classList.toggle("featured", entry === feature)
    const image = card.querySelector("img") as HTMLImageElement
    const use = card.querySelector("use") as SVGUseElement
    const indicator = card.querySelector(".selection span") as HTMLElement
    const verb = card.querySelector(".card-verb") as HTMLElement
    const caption = (name: string, value: string) => {
      const field = card.querySelector(name) as HTMLElement
      field.textContent = value
    }
    caption(".card-artist", piece.composer)
    caption(".card-title", piece.title)
    caption(".length", timecode(entry.durationSec))
    card.style.setProperty("--tint", piece.scene?.accent ?? "#f3ce90")
    if (piece.scene) {
      const [x, y] = piece.scene.focus
      image.style.objectPosition = `${x}% ${entry === feature ? 12 : y}%`
    }
    card.dataset.piece = entry.slug
    card.dataset.category = piece.presentation ?? "piano"
    card.onclick = () => {
      if (pending === entry) reset()
      else choose(entry)
    }
    grid.append(card)
    return { entry, card, image, use, indicator, verb }
  })
  // Filtering can expand one painting to the full page width. Upgrade just
  // that image if the preview would have to stretch beyond its own pixels.
  const panoramas = new ResizeObserver((changes) => {
    for (const { target, contentRect } of changes) {
      const item = cards.find(({ image }) => image === target)
      if (!item || contentRect.width <= item.image.naturalWidth) continue
      panoramas.unobserve(target)
      // Keep the preview on screen until the full painting is ready to draw.
      const painting = item.image.cloneNode() as HTMLImageElement
      painting.src = item.entry.artwork
      painting
        .decode()
        .then(() => {
          item.image.replaceWith(painting)
          item.image = painting
        })
        .catch(() => {
          // A missing full-size painting still leaves a usable preview.
        })
    }
  })
  for (const { image } of cards) {
    image.onload = () => {
      image.onload = null
      panoramas.observe(image)
    }
  }
  let current: CatalogueEntry | undefined
  let status: Status = "ready"
  let pending: CatalogueEntry | undefined
  function update() {
    for (const { card, use, indicator, entry, verb } of cards) {
      const selected = current === entry
      const playing = selected && status === "playing"
      const loading = entry === pending || (selected && status === "loading")
      card.setAttribute("aria-current", String(selected))
      card.setAttribute("aria-busy", String(loading))
      use.setAttribute("href", loading ? "#spinner" : playing ? "#volume" : "#play")
      indicator.textContent = playing ? "Now playing" : "Selected"
      verb.textContent =
        pending === entry
          ? "Cancel loading"
          : playing
            ? "Return to"
            : selected && status === "paused"
              ? "Resume"
              : "Play"
    }
  }
  function busy(entry?: CatalogueEntry, error = "") {
    pending = entry
    notice.hidden = !error
    notice.textContent = error
    update()
  }
  function reset() {
    cancel()
    busy()
  }
  function close() {
    reset()
    dialog.close()
  }
  element("dismiss-library").onclick = close
  dialog.oncancel = reset
  dialog.onclick = (event) => {
    if (event.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      close()
  }
  // One set of play buttons moves between the index and the in-player dialog.
  // A direct piece link skips all previews until the listener browses.
  let filter = "all"
  let scroll = 0
  let lastChoice: HTMLElement | null = null
  function display(category: string) {
    const visible: CatalogueEntry[] = []
    for (const { entry, card, image } of cards) {
      card.hidden = category !== "all" && card.dataset.category !== category
      if (card.hidden) continue
      if (!image.hasAttribute("src")) image.src = entry.preview
      visible.push(entry)
    }
    grid.dataset.count = String(visible.length)
    if (!home.hidden) {
      showText("home-count", summary(visible))
      note.hidden = visible.length !== 1
      if (!note.hidden) {
        const { collection, catalogue, description } = visible[0].piece
        showText("note-edition", `${collection} · ${catalogue}`)
        showText("note-text", description)
      }
    }
    update()
  }
  const categories = new Set(cards.map(({ card }) => card.dataset.category))
  element("filters").hidden = categories.size < 2
  for (const control of filters) {
    const category = control.dataset.filter ?? "all"
    control.hidden = category !== "all" && !categories.has(category)
    control.onclick = () => {
      reset()
      filter = category
      for (const item of filters) item.setAttribute("aria-pressed", String(item === control))
      display(filter)
    }
  }
  home.onkeydown = (event) => {
    if (event.key === "Escape" && pending) reset()
  }
  button.onclick = () => {
    dialog.append(grid, notice)
    display("all")
    dialog.showModal()
    grid.scrollTop = 0
  }
  return {
    busy,
    dialog,
    showHome(error: string) {
      current = undefined
      dialog.close()
      note.before(notice, grid)
      home.hidden = false
      display(filter)
      busy(undefined, error)
      home.scrollTop = scroll
      lastChoice?.focus({ preventScroll: true })
    },
    leaveHome() {
      if (home.hidden) return
      scroll = home.scrollTop
      lastChoice = grid.querySelector(".work-card:focus")
      home.hidden = true
    },
    sync(entry: CatalogueEntry, next: Status) {
      current = entry
      status = next
      if (dialog.open) update()
    },
  }
}
