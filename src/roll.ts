import { glow, noise } from "./light.ts"
import type { NoteEvent, Piece } from "./model.ts"
import { AFTERGLOW, FIRST_KEY, type Frame, type Key, LOOKAHEAD, pianoKeys } from "./music.ts"

const TAU = Math.PI * 2

function palette(color: string) {
  return { color, disk: glow(color) }
}

type Palette = ReturnType<typeof palette>

/** All motion is a function of the performance clock. Nothing to reset or
 * simulate forward when the listener jumps to another measure. */
export class Roll {
  private ctx: CanvasRenderingContext2D
  private pigments = new Map<number, Palette>()
  private keys: Key[] = []
  private width = 0
  private height = 0
  private mask = document.createElement("canvas")
  private gold: HTMLCanvasElement
  private lookahead: number
  private atmosphere: NonNullable<Piece["scene"]>["atmosphere"]
  private reduced = matchMedia("(prefers-reduced-motion: reduce)")

  constructor(canvas: HTMLCanvasElement, colors: Map<number, string>, scene?: Piece["scene"]) {
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Unable to draw the performance")
    this.ctx = ctx
    this.gold = glow(scene?.accent ?? "#ffdc99")
    this.lookahead = scene?.lookahead ?? LOOKAHEAD
    this.atmosphere = scene?.atmosphere ?? "dust"
    for (const [staff, color] of colors) this.pigments.set(staff, palette(color))
  }

  resize(width: number, height: number, dpr: number) {
    if (width <= 0 || height <= 0) return
    const { ctx } = this
    if (this.width === width && this.height === height && ctx.canvas.width === Math.round(width * dpr))
      return
    this.width = width
    this.height = height
    ctx.canvas.width = Math.round(width * dpr)
    ctx.canvas.height = Math.round(height * dpr)
    ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0)
    this.keys = pianoKeys(width)
  }

  /** Rebuild only when the stage or text changes. A cached alpha surface
   * avoids recompositing three full-width CSS gradients on every frame. */
  protectCaptions(title: DOMRect, passage: DOMRect, scoreHidden: boolean) {
    if (!this.keys.length) return
    const { width, height } = this.ctx.canvas
    this.mask.width = width
    this.mask.height = height
    const ctx = this.mask.getContext("2d")
    if (!ctx) throw new Error("Unable to draw caption mask")
    const paint = (ramp: CanvasGradient, stops: [number, string][]) => {
      for (const [at, color] of stops) ramp.addColorStop(Math.min(1, Math.max(0, at)), color)
      ctx.fillStyle = ramp
      ctx.fillRect(0, 0, width, height)
    }
    const vertical = () => ctx.createLinearGradient(0, 0, 0, height)
    if (passage.top >= this.height) {
      // The narrow layout moves the analysis below the instrument.
      const end = title.bottom / this.height
      paint(vertical(), [
        [Math.max(0.43, end), "transparent"],
        [Math.max(0.51, end), "#0001"],
        [Math.max(0.64, end + 0.16), "black"],
      ])
      return
    }
    const left = Math.min(0.45, (title.right + 6) / this.width)
    const right = Math.max(0.55, (passage.left - 6) / this.width)
    const below = Math.max(title.bottom, passage.bottom) / this.height
    paint(ctx.createLinearGradient(0, 0, width, 0), [
      [left, "transparent"],
      [left + 0.04, "black"],
      [right - 0.04, "black"],
      [right, "transparent"],
    ])
    paint(vertical(), [
      [below, "transparent"],
      [below + 0.14, "black"],
    ])
    ctx.globalCompositeOperation = "destination-in"
    paint(
      vertical(),
      scoreHidden
        ? [
            [0.23, "transparent"],
            [0.35, "#0001"],
            [0.42, "#000a"],
            [0.51, "black"],
          ]
        : [
            [0.28, "transparent"],
            [0.38, "#0001"],
            [0.49, "#000b"],
            [0.6, "black"],
          ],
    )
  }

  draw(frame: Frame) {
    if (!this.keys.length) return
    const { ctx, width, height } = this
    // Cover the complete backing store even when CSS height maps to a
    // fractional row. A partial clear can retain rounding from a prior frame.
    ctx.clearRect(-1, -1, width + 2, height + 2)
    if (!this.reduced.matches) {
      ctx.save()
      this.weather(frame.time)
      ctx.restore()
    }
    for (const n of frame.visible) {
      const key = this.keys[n.pitch - FIRST_KEY]
      const ink = this.pigments.get(n.staff)
      if (!key || !ink) continue
      const ahead = n.startSec - frame.time
      const end = ahead + n.durSec
      if (end > 0) this.bar(key, ink, ahead, end)
    }
    ctx.globalCompositeOperation = "lighter"
    for (const n of frame.visible) {
      const key = this.keys[n.pitch - FIRST_KEY]
      const ink = this.pigments.get(n.staff)
      if (!key || !ink) continue
      const age = frame.time - n.startSec
      if (age >= 0 && age < n.durSec + 0.12) this.impact(n, key, ink, age)
      if (age >= 0 && age < AFTERGLOW && !this.reduced.matches) this.sparks(n, key, ink, age)
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = "destination-in"
    ctx.drawImage(this.mask, 0, 0, width, height)
    ctx.globalCompositeOperation = "source-over"
  }

  private bar(key: Key, ink: Palette, ahead: number, end: number) {
    const { ctx, height } = this
    const w = key.width * (key.black ? 0.83 : 0.64)
    const x = key.center - w / 2
    const y = height * (1 - end / this.lookahead)
    const bottom = height * (1 - ahead / this.lookahead)
    const h = bottom - y
    // Fade distant bars as they enter the sky, including long bass notes.
    const fade = Math.min(1, Math.max(0, (bottom / height - 0.06) * 2.5))
    if (!fade) return
    const visibleY = Math.max(0, y)
    const size = Math.min(bottom, height) - visibleY
    ctx.globalAlpha = 0.48 * fade
    ctx.drawImage(ink.disk, x - w * 1.35, visibleY - w * 1.6, w * 3.7, size + 3.2 * w)
    const gloss = ctx.createLinearGradient(x, 0, x + w, 0)
    gloss.addColorStop(0, `${ink.color}aa`)
    gloss.addColorStop(0.09, ink.color)
    gloss.addColorStop(0.27, "#fffff298")
    gloss.addColorStop(0.48, ink.color)
    gloss.addColorStop(0.85, `${ink.color}c2`)
    gloss.addColorStop(1, "#ffffff9e")
    const r = Math.min(w * 0.32, h * 0.38)
    // Explicit arcs keep the edge stable across seeks. WebKit can rasterize
    // the same fractional roundRect stroke differently after a page change.
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, bottom, r)
    ctx.arcTo(x + w, bottom, x, bottom, r)
    ctx.arcTo(x, bottom, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
    ctx.fillStyle = ink.color
    ctx.globalAlpha = fade * 0.9
    ctx.fill()
    ctx.globalAlpha = fade * 0.82
    ctx.fillStyle = gloss
    ctx.fill()
    ctx.strokeStyle = "#fffbe0cf"
    ctx.lineWidth = Math.min(1.1, w / 9)
    ctx.stroke()
    ctx.globalAlpha = fade
    ctx.beginPath()
    ctx.moveTo(x + r, bottom - 1)
    ctx.lineTo(x + w - r, bottom - 1)
    ctx.strokeStyle = "#fffcec"
    ctx.stroke()
  }

  private impact(note: NoteEvent, key: Key, ink: Palette, age: number) {
    const { ctx, height } = this
    const energy = (0.45 + note.velocity / 125) * Math.min(1, (note.durSec + 0.12 - age) / 0.12)
    const attack = Math.max(0, 1 - age / 0.32) ** 2
    const radius = this.keys[0].width * (1.9 + attack * 1.45)
    const x = key.center
    ctx.globalAlpha = Math.min(1, energy * (0.6 + attack * 0.4))
    ctx.drawImage(ink.disk, x - radius, height - radius * 0.82, radius * 2, radius * 1.7)
    ctx.globalAlpha = Math.min(1, energy + 0.1)
    ctx.drawImage(ink.disk, x - radius * 1.4, height - radius * 0.1, radius * 2.8, radius * 0.21)
    ctx.drawImage(ink.disk, x - radius * 0.4, height - radius * 0.28, radius * 0.8, radius * 0.55)
  }

  private sparks(note: NoteEvent, key: Key, ink: Palette, age: number) {
    const { ctx, height } = this
    const scale = Math.min(1.6, Math.max(0.56, this.width / 1340))
    const seed = note.pitch * 181 + note.startSec
    const strength = 0.7 + note.velocity / 175
    for (let i = 0; i < 27; i++) {
      const n = seed + i * 11
      const life = 0.27 + noise(n + 1) * 0.58
      const t = age + (i < 12 ? noise(n) * 0.12 : -noise(n) * 0.055)
      if (t < 0 || t >= life) continue
      const dx = (noise(n + 2) - 0.5) * 210
      const dy = 80 + noise(n + 3) * 218
      const x = key.center + (dx * t + Math.sin(17 * t + i) * 2) * scale
      const y = height - (t * dy - 145 * t * t) * scale
      const r = (noise(n + 4) * 1.25 + 0.4) * scale
      ctx.globalAlpha = Math.min(1, (1 - t / life) ** 1.4 * strength)
      ctx.drawImage(ink.disk, x - r * 3, y - r * 3, r * 6, r * 6)
      ctx.fillStyle = i % 3 ? "#fffae7" : ink.color
      ctx.beginPath()
      ctx.ellipse(x, y, r * 0.66, r, -dx / 240, 0, TAU)
      ctx.fill()
    }
  }

  private weather(time: number) {
    const { ctx, width, height } = this
    ctx.globalCompositeOperation = "lighter"
    if (this.atmosphere === "rain") {
      ctx.strokeStyle = "#ffdab5"
      const count = Math.min(290, width / 6)
      for (let i = 0; i < count; i++) {
        const depth = noise(31 * i + 9)
        const fall = (time * (0.62 + 0.53 * depth) + noise(i + 2)) % 1
        const y = fall * (height + 42) - 21
        const x = width * noise(i * 8 + 1) + (0.5 - fall) * height * 0.36
        const length = 4 + depth * 14
        ctx.globalAlpha = 0.035 + depth * 0.14
        ctx.lineWidth = 0.45 + depth * 0.45
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x - length * 0.36, y + length)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
      return
    }
    if (this.atmosphere === "petals") {
      const count = Math.min(68, width / 21)
      for (let i = 0; i < count; i++) {
        const depth = noise(17 * i + 2)
        const fall = (time * (0.025 + 0.03 * depth) + noise(i + 41)) % 1
        const x = width * noise(i * 8 + 1) + Math.sin(time * 0.54 + i) * 19 + fall * 52
        const sway = Math.cos(time * 0.93 + i)
        const y = fall * (height + 28) - 14 + 6 * sway
        const radius = (1 + depth * 2.7) * Math.min(1.4, width / 900 + 0.3)
        ctx.globalAlpha = (0.24 + depth * 0.36) * (1 - Math.abs(2 * fall - 1) ** 5)
        ctx.fillStyle = i % 3 ? "#d3aeec" : "#fbdfdf"
        ctx.beginPath()
        ctx.ellipse(x, y, radius * (0.15 + Math.abs(sway) * 0.43), radius, 2 * sway + i, 0, TAU)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      return
    }
    const fireflies = this.atmosphere === "fireflies"
    const count = Math.floor(Math.min(180, width / 10))
    for (let i = 0; i < count; i++) {
      const x = width * noise(i * 8 + 1) + Math.sin(time * 0.24 + i) * (fireflies ? 27 : 6)
      const y = fireflies
        ? height * (0.4 + 0.58 * noise(i * 8 + 2)) + Math.cos(i + time * 0.36) * 19
        : height * ((noise(i * 8 + 2) + 1 - ((time * (0.008 + noise(i * 8 + 3) * 0.023)) % 1)) % 1)
      const glint = (0.5 + 0.5 * Math.sin(i + time * (0.65 + noise(i * 8 + 5)))) ** 2
      const r = 0.4 + noise(i * 8 + 4) * (fireflies ? 1.95 : 1.25)
      ctx.globalAlpha = (0.09 + 0.76 * glint) * Math.min(1, (y / height) * 4)
      ctx.drawImage(this.gold, x - r * 3.5, y - r * 3.5, r * 7, r * 7)
      ctx.fillStyle = "#ffffeb"
      ctx.beginPath()
      ctx.arc(x, y, r * 0.51, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = "source-over"
  }
}
