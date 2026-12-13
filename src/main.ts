import { Transport } from "./audio.ts"
import { Ensemble } from "./ensemble.ts"
import type { CatalogueEntry, PerformanceData, Piece } from "./model.ts"
import { frameAt, measureAt } from "./music.ts"
import { Orchestra } from "./orchestra.ts"
import { Piano } from "./piano.ts"
import { repertoire } from "./repertoire.ts"
import { Roll } from "./roll.ts"
import { layoutFor, readJson, Score } from "./score.ts"
import { element, icon, message, showText, timecode } from "./ui.ts"

function loadInfo(piece: Piece) {
  document.title = `${piece.title} · ${piece.composer} — Cadenza`
  const root = document.documentElement
  const ensemble = piece.presentation === "ensemble" || piece.presentation === "orchestra"
  element("piano-credit").hidden = ensemble
  element("ensemble-credit").hidden = !ensemble
  const { scene } = piece
  root.toggleAttribute("data-themed", Boolean(scene))
  root.style.setProperty("--gold", scene?.accent ?? "")
  root.style.setProperty("--surface", scene?.surface ?? "")
  root.style.setProperty("--shadow", scene?.shadow ?? "")
  root.style.setProperty("--focus", scene ? scene.focus.map((n) => `${n}%`).join(" ") : "")
  root.style.setProperty("--focus-x", scene ? `${scene.focus[0]}%` : "")
  root.style.setProperty("--zoom", scene ? String(scene.zoom) : "")
  // Keep the focus of a low landscape or a high moon below the title on a phone.
  root.style.setProperty(
    "--crop",
    scene ? String(Math.min(1.33, 0.93 / (1 - scene.focus[1] / 100))) : "",
  )
  document.querySelector("meta[name=theme-color]")?.setAttribute("content", scene?.shadow ?? "#070f1c")
  element("legend").replaceChildren()
  element("edition").replaceChildren()
  for (const name of ["composer", "title", "collection", "catalogue"] as const)
    showText(name, piece[name])
  showText("notes-name", piece.title)
  showText("notes-byline", `${piece.composer}  ·  ${piece.year}  ·  ${piece.catalogue}`)
  showText("story", piece.description)

  const colors = new Map<number, string>()
  for (const part of piece.parts) {
    if (piece.presentation === "orchestra") break
    for (const staff of [...part.staves].reverse()) {
      if (!ensemble) colors.set(staff.number, staff.color)
      const li = document.createElement("li")
      li.style.setProperty("--tone", staff.color)
      li.dataset.family = part.family
      li.textContent = staff.name
      element("legend").append(li)
    }
  }
  const link = (href: string, label: string) => {
    const anchor = document.createElement("a")
    anchor.textContent = label
    anchor.href = href
    anchor.target = "_blank"
    anchor.rel = "noreferrer"
    return anchor
  }
  const { credit } = piece
  element("edition").append(
    "Score from ",
    link(credit.source, credit.edition),
    " · ",
    link(credit.licenseUrl, credit.license),
    credit.changes ? `. ${credit.changes}` : ".",
  )
  return colors
}

function setupProgram(piece: Piece, data: PerformanceData, deck: Transport) {
  const printedRange = (section: Piece["analysis"][number]) =>
    `${data.measures[section.from - 1].number}–${data.measures[section.to - 1].number}`
  const dialog = element<HTMLDialogElement>("notes")
  const passages = element("passages")
  passages.replaceChildren()
  const rows: HTMLButtonElement[] = []
  const marks = element("marks")
  marks.replaceChildren()
  const grouped = piece.analysis.some((s) => s.heading)
  marks.classList.toggle("grouped", grouped)
  const body = dialog.querySelector(".notes-body")
  if (body) body.scrollTop = 0
  dialog.querySelector("details")?.removeAttribute("open")
  for (const section of piece.analysis) {
    if (section.heading) {
      const heading = document.createElement("h4")
      heading.textContent = section.heading
      passages.append(heading)
    }
    const row = document.createElement("button")
    const from = data.measures[section.from - 1].startSec
    row.type = "button"
    for (const text of [timecode(from), section.name, printedRange(section)]) {
      const item = document.createElement("span")
      item.textContent = text
      row.append(item)
    }
    row.title = section.description
    row.onclick = () => {
      dialog.close()
      deck.seek(from)
    }
    passages.append(row)
    rows.push(row)
    if (from > 0) {
      const mark = document.createElement("i")
      if (section.heading) mark.classList.add("division")
      mark.style.left = `${(from / data.durationSec) * 100}%`
      marks.append(mark)
    }
  }
  element("program").onclick = () => {
    dialog.showModal()
    // On a long movement the reprise can be several screens down.
    // Reveal the current cue once, then let the listener browse freely.
    if (!grouped || !body) return
    const active = rows[locate()]
    const box = active.getBoundingClientRect()
    const viewport = body.getBoundingClientRect()
    if (box.top < viewport.top || box.bottom > viewport.bottom)
      active.scrollIntoView({ block: "center" })
  }
  element("dismiss").onclick = () => dialog.close()
  dialog.onclick = (event) => {
    if (event.target === dialog && event.clientX < dialog.getBoundingClientRect().left) dialog.close()
  }
  function locate() {
    return piece.analysis.findLastIndex((s) => data.measures[s.from - 1].startSec <= deck.time)
  }
  element("previous").onclick = () => {
    const i = locate()
    const start = data.measures[piece.analysis[i].from - 1].startSec
    deck.seek(
      deck.time - start > 2 || !i ? start : data.measures[piece.analysis[i - 1].from - 1].startSec,
    )
  }
  element("forward").onclick = () => {
    const next = piece.analysis[locate() + 1]
    deck.seek(next ? data.measures[next.from - 1].startSec : 0)
  }
  let current = -1
  return (measure: number) => {
    const i = piece.analysis.findIndex((section) => measure <= section.to)
    if (current === i) return false
    if (current >= 0) rows[current].removeAttribute("aria-current")
    current = i
    const section = piece.analysis[i]
    showText("range", `Measures ${printedRange(section)}`)
    showText("movement", section.name)
    showText("harmony", section.description)
    rows[i].setAttribute("aria-current", "true")
    const last = i === piece.analysis.length - 1
    element("forward").title = last ? "Return to beginning" : "Next passage"
    element("forward").setAttribute("aria-label", element("forward").title)
    return true
  }
}

function setupSeek(deck: Transport, data: PerformanceData) {
  const seek = element<HTMLInputElement>("seek")
  const hint = element("hint")
  hint.hidden = true
  seek.max = String(deck.duration)
  showText("duration", timecode(deck.duration))
  let pointer: number | undefined
  let resume = false
  const preview = (e: PointerEvent) => {
    if (!e.isPrimary) return
    const rect = seek.getBoundingClientRect()
    const thumb = parseFloat(getComputedStyle(seek).getPropertyValue("--thumb"))
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left - thumb / 2) / (rect.width - thumb)))
    const time = fraction * deck.duration
    if (pointer === e.pointerId) {
      seek.value = String(time)
      deck.seek(time)
    }
    showText("hint", `${timecode(time)} · m. ${measureAt(data.measures, time).number}`)
    hint.hidden = false
    hint.style.left = `clamp(42px, ${fraction * 100}%, 100% - 42px)`
  }
  seek.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    // Keep the native accessible slider, but own the drag. WebKit otherwise
    // loses track of the thumb when pointer capture starts during playback.
    e.preventDefault()
    seek.focus({ preventScroll: true })
    pointer = e.pointerId
    resume = deck.status === "playing"
    if (resume) deck.pause()
    seek.setPointerCapture(e.pointerId)
    preview(e)
  }
  seek.oninput = () => deck.seek(seek.valueAsNumber)
  seek.onpointermove = preview
  seek.onpointerleave = () => {
    if (pointer === undefined) hint.hidden = true
  }
  const finish = (event: PointerEvent) => {
    if (pointer !== event.pointerId) return
    if (event.type === "pointerup") preview(event)
    hint.hidden = true
    pointer = undefined
    if (resume && deck.status !== "ended") void deck.play()
  }
  seek.onpointerup = seek.onpointercancel = seek.onlostpointercapture = finish
  return (time: number) => {
    if (pointer === undefined) seek.value = String(time)
    const stamp = timecode(time)
    seek.style.setProperty("--percent", `${(100 * time) / deck.duration}%`)
    showText("elapsed", stamp)
    const description = `${stamp} of ${timecode(deck.duration)}`
    if (seek.getAttribute("aria-valuetext") !== description)
      seek.setAttribute("aria-valuetext", description)
  }
}

function setupControls(deck: Transport) {
  const toggle = element("toggle")
  const loop = element("loop")
  const show = element("show-score")
  const level = element<HTMLInputElement>("level")
  let remembered = deck.volume
  toggle.onclick = () => {
    if (deck.status === "playing" || deck.status === "loading") deck.pause()
    else void deck.play()
  }
  loop.onclick = () => {
    deck.looping = !deck.looping
  }
  level.oninput = () => {
    deck.volume = level.valueAsNumber
  }
  element("sound").onclick = () => {
    if (deck.volume > 0) {
      remembered = deck.volume
      deck.volume = 0
    } else deck.volume = remembered
  }
  show.onclick = () => {
    const paper = element("paper")
    paper.hidden = !paper.hidden
    element("viewer").classList.toggle("no-score", paper.hidden)
    show.setAttribute("aria-pressed", String(!paper.hidden))
    show.title = paper.hidden ? "Show sheet music" : "Hide sheet music"
  }
  const fullscreen = element("fullscreen")
  if (!document.fullscreenEnabled) fullscreen.parentElement?.classList.add("no-fullscreen")
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      message("Fullscreen is unavailable in this browser.")
    }
  }
  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement) icon("fullscreen", "contract", "Exit fullscreen")
    else icon("fullscreen", "expand", "Enter fullscreen")
  })
  window.addEventListener("pagehide", () => deck.pause())
  return () => {
    const { status, volume } = deck
    toggle.dataset.status = status
    if (status === "playing") icon("toggle", "pause", "Pause")
    else if (status === "loading") icon("toggle", "spinner", "Cancel loading")
    else if (status === "ended") icon("toggle", "replay", "Play again")
    else icon("toggle", "play", status === "error" ? "Retry" : "Play")
    message(
      status === "error"
        ? "Couldn’t load the performance. Press play to retry."
        : status === "loading"
          ? "Loading performance…"
          : "",
    )
    loop.setAttribute("aria-pressed", String(deck.looping))
    loop.title = deck.looping ? "Turn off repeat" : "Repeat piece"
    level.value = String(volume)
    level.style.setProperty("--percent", `${volume * 100}%`)
    icon("sound", volume ? "volume" : "mute", volume ? "Mute" : "Unmute")
  }
}

/** Prepare a complete frame before touching the visible performance. */
async function prepare(entry: CatalogueEntry, signal?: AbortSignal) {
  const scene = new Image()
  scene.id = "scene"
  scene.alt = ""
  scene.fetchPriority = "high"
  scene.src = entry.artwork
  const score = new Score(element("engraving"), entry.layouts, entry.piece.parts)
  const layout = layoutFor(innerWidth, innerHeight, entry.piece.presentation)
  const [data] = await Promise.all([
    readJson<PerformanceData>(entry.events, signal),
    score.load(layout, signal),
    scene.decode(),
    Promise.allSettled([
      document.fonts.load("500 18px Manrope"),
      document.fonts.load("500 64px Cormorant"),
      document.fonts.load("italic 500 24px Cormorant"),
    ]),
  ])
  return { entry, scene, score, data, layout }
}

function stage(prepared: Awaited<ReturnType<typeof prepare>>, deck: Transport) {
  const { entry, scene, score, data } = prepared
  let layout = prepared.layout
  const colors = loadInfo(entry.piece)
  // The left caption would cover low bass runs. Keep it in one corner
  // throughout a work so it never jumps in response to an individual note.
  element("legend").classList.toggle(
    "compact",
    entry.piece.presentation !== "orchestra" && data.notes.some((note) => note.pitch < 36),
  )
  const lookahead = entry.piece.scene?.lookahead
  const pianoCanvas = element<HTMLCanvasElement>("piano")
  const rollCanvas = element<HTMLCanvasElement>("roll")
  const { presentation } = entry.piece
  const ensemble = presentation === "ensemble" || presentation === "orchestra"
  const piano = ensemble ? undefined : new Piano(pianoCanvas, colors)
  const roll =
    presentation === "orchestra"
      ? new Orchestra(rollCanvas, entry.piece, data, element("legend"), scene)
      : ensemble
        ? new Ensemble(rollCanvas, entry.piece, data, element("legend"))
        : new Roll(rollCanvas, colors, entry.piece.scene)
  const analysis = setupProgram(entry.piece, data, deck)
  const playhead = setupSeek(deck, data)
  const viewer = element("viewer")
  const work = element("title").parentElement as HTMLElement
  const panel = element("range").parentElement as HTMLElement
  const paper = element("paper")
  const change = !viewer.hidden
  element("scene").replaceWith(scene)
  element("loading").hidden = true
  viewer.hidden = false
  viewer.dataset.piece = entry.slug
  viewer.dataset.presentation = entry.piece.presentation ?? "piano"
  pianoCanvas.hidden = ensemble
  if (change && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    scene.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 540, easing: "ease-out" })
    work.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: "ease-out" })
  }
  function render(time: number, resized = false) {
    const frame = frameAt(data, time, lookahead)
    if (analysis(frame.measure.index) || resized) {
      const title = work.getBoundingClientRect()
      viewer.style.setProperty("--caption-end", `${title.bottom}px`)
      if (roll instanceof Roll)
        roll.protectCaptions(title, panel.getBoundingClientRect(), Boolean(paper.hidden))
    }
    piano?.draw(frame)
    roll.draw(frame)
    if (!paper.hidden) score.draw(frame, data.measures)
    playhead(time)
  }
  const resize = () => {
    const scale = Math.min(2, window.devicePixelRatio || 1)
    const { width, height } = rollCanvas.getBoundingClientRect()
    const next = layoutFor(innerWidth, innerHeight, entry.piece.presentation)
    piano?.resize(width, pianoCanvas.getBoundingClientRect().height, scale)
    roll.resize(width, height, scale)
    if (next !== layout) {
      layout = next
      const isCurrent = () => !viewer.hidden && scene.isConnected && layout === next
      score
        .load(next)
        .then(() => {
          if (isCurrent()) render(deck.time)
        })
        .catch(() => {
          if (isCurrent()) message("Couldn’t resize the score. The previous layout is still available.")
        })
    }
    render(deck.time, true)
  }
  resize()
  return { entry, render, resize }
}

async function start() {
  const entries = await readJson<CatalogueEntry[]>("/catalog.json")
  const deck = new Transport()
  const controls = setupControls(deck)
  const viewer = element("viewer")
  const home = element("home")
  const notes = element<HTMLDialogElement>("notes")
  let view: ReturnType<typeof stage> | undefined
  let raf = 0
  let pending: AbortController | undefined
  const cancel = () => {
    pending?.abort()
    pending = undefined
  }
  // Back and Forward change the URL before the score arrives. A listener
  // cancelling that request should keep the address of the visible screen.
  const cancelChoice = () => {
    if (!pending) return
    cancel()
    history.replaceState(null, "", urlFor(view?.entry))
    message("")
  }
  const gallery = repertoire(entries, (entry) => void change(entry, true), cancelChoice)
  function animate() {
    raf = 0
    view?.render(deck.tick())
    if (deck.status === "playing") raf = requestAnimationFrame(animate)
  }
  deck.onChange = () => {
    if (!view) return
    controls()
    gallery.sync(view.entry, deck.status)
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    view.render(deck.time)
    if (deck.status === "playing") raf = requestAnimationFrame(animate)
  }
  function urlFor(entry?: CatalogueEntry) {
    const url = new URL(location.href)
    if (entry) url.searchParams.set("piece", entry.slug)
    else url.searchParams.delete("piece")
    return url
  }
  function showHome(error = "") {
    cancel()
    notes.close()
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    view = undefined
    deck.select()
    viewer.hidden = true
    delete viewer.dataset.piece
    controls()
    element("loading").hidden = true
    document.title = "Repertoire — Cadenza"
    document.querySelector("meta[name=theme-color]")?.setAttribute("content", "#070f1c")
    gallery.showHome(error)
  }
  async function change(entry: CatalogueEntry, play: boolean) {
    if (play) cancelChoice()
    else cancel()
    gallery.busy()
    if (!play) {
      gallery.dialog.close()
      notes.close()
      deck.pause()
    }
    if (view?.entry === entry) {
      gallery.dialog.close()
      message("")
      if (play) void deck.play()
      return
    }
    const request = new AbortController()
    pending = request
    const fromHome = !home.hidden
    if (play || fromHome) gallery.busy(entry)
    else if (view) message("Preparing the score…")
    try {
      // Unlock in the click stack. Playback is only started by a deliberate
      // play gesture, never by opening a deep link or browsing history.
      const [next] = await Promise.all([
        prepare(entry, request.signal),
        play ? deck.unlock() : undefined,
      ])
      if (request.signal.aborted) return
      if (play) history.pushState(null, "", urlFor(entry))
      pending = undefined
      gallery.leaveHome()
      deck.select(entry)
      view = stage(next, deck)
      gallery.busy()
      gallery.dialog.close()
      deck.onChange()
      if (play) void deck.play()
      if (fromHome) element("toggle").focus({ preventScroll: true })
    } catch (error) {
      if (request.signal.aborted) return
      console.error(error)
      cancel()
      if (play) gallery.busy(undefined, "Couldn’t open this performance. Select it to try again.")
      else if (view) {
        history.replaceState(null, "", urlFor(view.entry))
        message("Couldn’t open that score. Choose it in Repertoire to retry.")
      } else {
        history.replaceState(null, "", urlFor())
        showHome("Couldn’t open that performance. Choose a work to try again.")
      }
    }
  }
  function navigate() {
    const slug = new URLSearchParams(location.search).get("piece")
    const entry = entries.find((candidate) => candidate.slug === slug)
    if (entry) return change(entry, false)
    if (slug !== null) history.replaceState(null, "", urlFor())
    showHome(slug ? "That performance isn’t available. Choose another work." : "")
  }
  element("home-link").onclick = (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    history.pushState(null, "", urlFor())
    showHome()
  }
  window.addEventListener("popstate", navigate)
  window.addEventListener("pagehide", cancel)
  const observer = new ResizeObserver(() => view?.resize())
  observer.observe(element("roll"))
  observer.observe(element("piano"))
  await navigate()
}

start().catch((error) => {
  console.error(error)
  const loading = element("loading")
  loading.hidden = false
  const message = loading.querySelector("p")
  if (message) message.textContent = "The repertoire couldn’t be loaded."
  const retry = loading.querySelector("button")
  if (retry) {
    retry.hidden = false
    retry.onclick = () => location.reload()
  }
})
