import { glow, noise } from "./light.ts"
import type { NoteEvent, PerformanceData, Piece } from "./model.ts"
import { AFTERGLOW, type Frame, LOOKAHEAD } from "./music.ts"

const clamp = (x: number) => Math.max(0, Math.min(x, 1))
const circle = Math.PI * 2

interface Line {
  color: string
  light: HTMLCanvasElement
  ribbon?: CanvasGradient
  center: number
  y: number
}
interface Gesture {
  note: NoteEvent
  pitches: number[]
  line: Line
  next?: Gesture
  attackAfter?: number
}

/**
 * Each desk keeps one place on the water. Read the score from left to right
 * as the music travels past a stationary column of light. A double stop has
 * two pitches but only one bow, one glint and one reflection. Wind players
 * have one pitch at a time, with a ribbon that opens out on long breaths.
 */
export class Ensemble {
  private ctx: CanvasRenderingContext2D
  private gestures = new Map<NoteEvent, Gesture>()
  private lines: Line[] = []
  private width = 0
  private height = 0
  private left = 0
  private now = 0
  private right = 0
  private row = 0
  private unit = 1
  private speed = 0
  private horizon: number
  private legend: HTMLElement
  private dust?: HTMLCanvasElement
  private reduced = matchMedia("(prefers-reduced-motion: reduce)")

  constructor(canvas: HTMLCanvasElement, piece: Piece, data: PerformanceData, legend: HTMLElement) {
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Missing performance canvas")
    this.ctx = ctx
    this.legend = legend
    this.horizon = piece.scene?.lookahead ?? LOOKAHEAD
    if (piece.scene?.atmosphere === "dust") this.dust = glow(piece.scene.accent)
    for (const part of piece.parts) {
      const notes = data.notes.filter((n) => n.part === part.id)
      const pitches = notes.map((n) => n.pitch).sort((a, b) => a - b)
      const color = part.staves[0].color
      const line = { color, light: glow(color), center: pitches[Math.floor(pitches.length / 2)], y: 0 }
      this.lines.push(line)
      let previous: Gesture | undefined
      for (const note of notes) {
        if (previous && previous.note.startSec === note.startSec) {
          previous.pitches.push(note.pitch)
          continue
        }
        const gesture = { note, line, pitches: [note.pitch] }
        if (previous) {
          previous.attackAfter = note.startSec
          if (Math.abs(previous.note.startSec + previous.note.durSec - note.startSec) < 0.002)
            previous.next = gesture
        }
        this.gestures.set(note, gesture)
        previous = gesture
      }
    }
  }

  resize(width: number, height: number, dpr: number) {
    if (width <= 0 || height <= 0) return
    const { ctx } = this
    this.width = width
    this.height = height
    ctx.canvas.width = Math.round(width * dpr)
    ctx.canvas.height = Math.round(height * dpr)
    ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0)
    ctx.lineJoin = "round"
    ctx.lineCap = "round"
    const labels = Array.from(this.legend.children, (el) => el.getBoundingClientRect())
    const top = ctx.canvas.getBoundingClientRect().top
    for (const [i, label] of labels.entries()) this.lines[i].y = label.top + label.height / 2 - top
    this.row = labels[0].height
    this.left = labels[0].right + Math.min(width * 0.015, 22)
    this.right = width * (width < 700 ? 0.98 : 0.935)
    this.now = Math.max(width * 0.336, this.left + (this.right - this.left) * 0.182)
    this.unit = Math.max(0.56, Math.min(1.65, this.row / 38, width / 1220))
    // Fewer upcoming beats fit on narrow screens. Keep sixteenths distinct.
    this.speed = Math.max(86, (this.right - this.now) / this.horizon)
    // Long breaths can extend beyond the visible water even when the head
    // is in full view. Fade the ink at both edges without dimming the head.
    for (const line of this.lines) {
      const ink = ctx.createLinearGradient(this.left, 0, this.right, 0)
      ink.addColorStop(0, `${line.color}00`)
      ink.addColorStop(0.06, line.color)
      ink.addColorStop(0.93, line.color)
      ink.addColorStop(1, `${line.color}00`)
      line.ribbon = ink
    }
  }

  private pitch(line: Line, n: number) {
    return line.y - Math.tanh((n - line.center) / 9) * this.row * 0.275
  }

  private halo(line: Line, x: number, y: number, w: number, h: number, intensity: number) {
    this.ctx.globalAlpha = clamp(intensity)
    this.ctx.drawImage(line.light, x - w, y - h, w * 2, h * 2)
  }

  private ribbon(g: Gesture, time: number, x: number, y: number, end: number, alpha: number) {
    const { ctx, row, unit: u } = this
    const { line, note, next } = g
    const fast = (note.stroke === "trill" && note.durSec < 0.24) || note.stroke === "grace"
    const connect = next && note.stroke !== "staccato"
    const tip = connect ? this.pitch(line, next.note.pitch) : y
    const width = (end - x) * (note.stroke === "staccato" ? 0.54 : 1)
    const strength = clamp(0.35 + note.velocity / 130)
    const depth = Math.min(row * 0.29, width * 0.115) * strength
    // Both edges start and end at the actual pitches. The swell between
    // them moves slowly with the air. A written rest leaves open water.
    const phase = this.reduced.matches ? 0 : Math.sin(2.6 * time + note.startSec * 3)
    const bend = depth * (0.65 + phase * 0.24)
    const drift = depth * (next?.note.stroke === "slur" ? 1.16 : 0.7)
    const a = x + width / 3
    const b = x + (width * 2) / 3
    ctx.fillStyle = ctx.strokeStyle = line.ribbon ?? line.color
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.bezierCurveTo(a, y - drift - bend, b, tip + bend, x + width, tip)
    ctx.lineWidth = Math.max(0.82, u * 1.32)
    ctx.globalAlpha = alpha * 0.91
    ctx.stroke()
    if (!fast) {
      ctx.bezierCurveTo(b, tip + drift, a, y + bend * 0.54, x, y)
      ctx.globalAlpha = alpha * 0.21
      ctx.fill()
      ctx.globalAlpha = alpha * 0.48
      ctx.lineWidth = u * 0.9
      ctx.stroke()
      ctx.globalAlpha = alpha * 0.08
      ctx.lineWidth = u * 6
      ctx.stroke()
      this.halo(line, a, y - drift * 0.38, width * 0.55, u * 7.3, alpha * 0.19)
    }
    // Open pearls on the winds, filled noteheads on the strings. Keep
    // trills small enough to read as a run of separate changes.
    const r = u * (fast ? 2.45 : 4.25) * (0.78 + strength * 0.26)
    this.halo(line, x, y, r * 5.4, r * 3.9, alpha * 0.49)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, circle)
    ctx.globalCompositeOperation = "source-over"
    ctx.globalAlpha = alpha * 0.93
    ctx.fillStyle = fast ? line.color : "#0b3638"
    ctx.fill()
    ctx.lineWidth = Math.max(1, u * (fast ? 0.85 : 1.68))
    ctx.stroke()
    ctx.globalCompositeOperation = "lighter"
    this.halo(line, x - r * 0.35, y - r * 0.7, r * 0.92, r * 0.75, alpha * 0.85)
  }

  private trace(g: Gesture, time: number) {
    const { ctx, speed, unit, now, row } = this
    const { line, note, pitches, next } = g
    const age = time - note.startSec
    const x = now - age * speed
    const length = note.durSec * speed
    const end = x + length
    if (end < this.left || x > this.right) return
    const alpha =
      clamp(1 - (age - note.durSec) / AFTERGLOW) ** 1.85 *
      clamp((this.right - x) / (unit * 64)) *
      clamp((end - this.left) / (unit * 52))
    const y = this.pitch(line, Math.max(...pitches))
    if (note.family === "woodwind") return this.ribbon(g, time, x, y, end, alpha)
    const power = clamp(0.24 + note.velocity / 122)
    const fast = note.stroke === "measured" || (note.stroke === "trill" && note.durSec < 0.24)
    const linked = next && note.stroke === "slur" && next.note.stroke === "slur"
    const separated = note.stroke === "staccato"
    const tip = separated ? x + length * 0.54 : end
    ctx.strokeStyle = ctx.fillStyle = line.color
    if (!fast) {
      // Narrow threads give the duration. Lift the thread into an arch
      // between slurred notes and break it cleanly at each written rest.
      const y2 = next ? this.pitch(line, Math.max(...next.pitches)) : y
      const lift = linked
        ? Math.min(row * 0.49, length * 0.43)
        : next && !separated
          ? Math.min(row * 0.14, length * 0.1)
          : 0
      const tail = next && !separated ? y2 : y
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x + (tip - x) * 0.35, y - lift, tip - (tip - x) * 0.42, tail - lift, tip, tail)
      ctx.lineWidth = (linked ? 1.55 : 1) * unit
      ctx.globalAlpha = alpha * (linked ? 0.97 : next ? 0.63 : 0.42)
      ctx.stroke()
      ctx.lineWidth = 4.5 * unit
      ctx.globalAlpha = alpha * 0.08
      ctx.stroke()
      this.halo(line, x + length * 0.36, y, Math.min(length * 0.69, 74 * unit), 6 * unit, alpha * 0.19)
    }
    // A measured double stop gets one diagonal per bow change. Showing
    // both heads as dashes obscures the rhythm when they are a third apart.
    const heads = note.stroke === "measured" ? [Math.max(...pitches)] : pitches
    for (const [i, pitch] of heads.entries()) {
      const py = this.pitch(line, pitch)
      const a = alpha * (0.53 + power * 0.47) * (heads.length > 1 ? 0.82 : 1)
      const r = unit * (fast ? 2.7 : 4.15) * (note.stroke === "grace" ? 0.66 : 1) * (0.78 + power * 0.26)
      if (!fast && note.stroke !== "grace") {
        ctx.globalAlpha = a * 0.74
        ctx.lineWidth = unit
        ctx.beginPath()
        ctx.moveTo(x - r * 0.96, py + 0.6 * unit)
        ctx.lineTo(x - r * 0.96, py + Math.min(row * 0.27, 10 * unit))
        ctx.stroke()
      }
      this.halo(line, x, py, r * 6.7, r * 3.8, a * 0.44)
      // Paint the head in its own pigment. Accumulating its light on top
      // of the halo would bleach the four colours to white.
      ctx.globalCompositeOperation = "source-over"
      ctx.globalAlpha = a
      ctx.beginPath()
      if (fast) {
        const span = Math.min(length * 0.34, 5.25 * unit)
        ctx.lineWidth = Math.max(1, unit * 2.35)
        ctx.moveTo(x - span, py + 2.55 * unit)
        ctx.lineTo(x + span, py - 2.55 * unit)
        ctx.stroke()
      } else {
        ctx.ellipse(x, py, r * 1.14, r * 0.74, -0.39, 0, circle)
        ctx.fill()
        ctx.fillStyle = "#fff7db"
        ctx.globalAlpha = a * 0.45
        ctx.beginPath()
        ctx.ellipse(x + 0.2 * unit, py - 0.4 * unit, r * 0.76, r * 0.42, -0.39, 0, circle)
        ctx.fill()
        ctx.fillStyle = line.color
      }
      ctx.globalCompositeOperation = "lighter"
      if (!this.reduced.matches && i === 0) {
        this.halo(line, x, py + row * 0.36, 15 * unit, 2 * unit, a * 0.15)
        if (line === this.lines.at(-1)) {
          // The last line has open water beneath it. Each passing bow
          // casts a few broken flecks, refracted independently of the star.
          const wave = Math.sin(x * 0.057 + time * 2.7)
          this.halo(line, x, py + row * 0.36, 4.6 * unit, 17 * unit, a * 0.31)
          for (let j = 0; j < 4; j++) {
            const dx = wave * (j + 1) * unit
            const dy = (6 + j * 4 + noise(j) * 3) * unit
            this.halo(
              line,
              x + dx,
              py + dy,
              (8 + wave * 3 + noise(j) * 6) * unit,
              1.66 * unit,
              a * (0.5 - j * 0.09),
            )
          }
        }
      }
    }
  }

  private breath(g: Gesture, x: number, y: number, time: number, energy: number) {
    const { ctx, row, unit: u } = this
    const { line, note } = g
    const reduced = this.reduced.matches
    if (g.next && note.stroke !== "staccato") {
      // Travel down the middle of the two curves. Both have horizontal
      // controls at thirds, so the distance fraction is the time fraction.
      const progress = clamp((time - note.startSec) / note.durSec)
      const move = progress * progress * (3 - 2 * progress)
      y += (this.pitch(line, g.next.note.pitch) - y) * move
    }
    const pulse = reduced ? 0 : Math.sin((time - note.startSec) * 5)
    const radius = u * (7.5 + 2.4 * energy + 0.78 * pulse)
    this.halo(line, x, y, u * 70, u * 29, energy * 0.55)
    this.halo(line, x, y, u * 23, u * 20, energy)
    this.halo(line, x, y, u * 86, u * 3.8, energy * 0.79)
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, circle)
    ctx.strokeStyle = line.color
    ctx.lineWidth = u * 1.28
    ctx.globalAlpha = clamp(energy * 1.2)
    ctx.stroke()
    ctx.fillStyle = "#fffee9"
    ctx.globalAlpha = clamp(energy * 1.8)
    ctx.beginPath()
    ctx.arc(x, y, 4.2 * u, 0, circle)
    ctx.fill()
    if (reduced) return
    // A small wake through the light. Derive every point from score time
    // so the exact same eddy returns when a listener scrubs backwards.
    for (let i = 0; i < 13; i++) {
      const seed = i + line.center
      const p = (time * (0.9 + noise(seed) * 0.51) + noise(seed + 13)) % 1
      const dx = (5 + p * (36 + 45 * noise(seed + 7))) * u
      const dy = (noise(seed + 24) - 0.5) * row * 0.65 + Math.sin(p * 7 + seed) * 3 * u
      const r = (0.68 + noise(seed + 8) * 1.06) * u
      const opacity = energy * (1 - p) ** 0.68
      this.halo(line, x - dx, y + dy, r * 3.6, r * 2.8, opacity * 0.61)
      ctx.globalAlpha = opacity
      ctx.beginPath()
      ctx.arc(x - dx, y + dy, r, 0, circle)
      ctx.fill()
    }
  }

  private glint(g: Gesture, time: number, release = 1) {
    const { ctx, now: x, unit: u } = this
    const { line, note, pitches } = g
    const age = time - note.startSec
    const y = this.pitch(line, Math.max(...pitches))
    const power = 0.56 + 0.44 * clamp(note.velocity / 93)
    const strike = this.reduced.matches ? 0 : Math.exp(-age * 9) * (note.stroke === "trill" ? 0.42 : 1)
    const energy = power * (0.69 + 0.38 * strike) * release
    if (note.family === "woodwind") return this.breath(g, x, y, time, energy)
    const size = u * (0.72 + energy * 0.4)
    this.halo(line, x, y, 61 * size, 47 * size, energy * 0.49)
    this.halo(line, x, y, 22 * size, 23 * size, energy * 0.83)
    this.halo(line, x, y, 105 * size, 3 * size, energy * 0.64)
    this.halo(line, x, y, 3.4 * size, 54 * size, energy * 0.71)
    // Tapered diffraction rays surround the point of contact.
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(size, size)
    ctx.fillStyle = "#fffdf2"
    ctx.globalAlpha = clamp(0.52 * release + energy * 0.68)
    ctx.beginPath()
    for (let i = 0; i < 16; i++) {
      const radius = i % 4 === 0 ? (i % 8 === 0 ? 19 : 23) : i % 2 === 0 ? 9 : 2.7
      const theta = (i * circle) / 16
      ctx.lineTo(Math.cos(theta) * radius, Math.sin(theta) * radius)
    }
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    if (this.reduced.matches) return
    const depth = Math.min(this.height - y, this.row * (line === this.lines.at(-1) ? 1.9 : 0.54))
    this.halo(line, x, y + depth * 0.31, 11 * u, depth * 0.77, energy * 0.29)
    ctx.strokeStyle = line.color
    for (let i = 0; i < Math.floor(depth / (2.5 * u)); i++) {
      const t = ((i + 0.65 + noise(i) * 0.78) * 2.5 * u) / depth
      const ripple = Math.sin(time * 4 + t * 19 + noise(i) * 8)
      const cx = x + (ripple * 12 + 19 * noise(i + 2) - 9) * u * t
      const cy = y + t * depth
      const w = (7 + noise(i - 3) * (15 + 18 * t)) * u
      const light = energy * clamp(1 - t) ** 0.68 * (0.39 + noise(i) * 0.66)
      this.halo(line, cx, cy, w, (1.2 + noise(i + 5) * 1.6) * u, light)
      this.halo(line, cx + ripple * w * 0.45, cy + u, w * 0.62, 1.48 * u, light * 0.77)
    }
  }

  private sunlight(time: number) {
    if (!this.dust || this.reduced.matches) return
    const { ctx, width, height, unit } = this
    const narrow = width < height
    const top = narrow ? 0.35 : 0.19
    const bottom = narrow ? 0.61 : 0.55
    const count = Math.min(52, width / 22)
    ctx.fillStyle = "#fff6bf"
    for (let i = 0; i < count; i++) {
      const p = (noise(i) + time * (0.047 + 0.044 * noise(i + 100))) % 1
      const x = width * (0.36 + noise(i + 30) * 0.24) + 13 * unit * Math.sin(time * 0.63 + i)
      const y = height * (bottom - p * (bottom - top))
      const light = Math.sin(p * Math.PI) * (0.36 + 0.32 * Math.sin(2 * time + i * 19))
      const r = (0.52 + noise(i + 4) * 0.84) * unit
      ctx.globalAlpha = light * 0.43
      ctx.drawImage(this.dust, x - 5 * r, y - 5 * r, 10 * r, 10 * r)
      ctx.globalAlpha = light
      ctx.beginPath()
      ctx.arc(x, y, r, 0, circle)
      ctx.fill()
    }
  }

  draw(frame: Frame) {
    const { ctx, width, height, now, unit } = this
    ctx.clearRect(0, 0, width, height)
    if (!this.row) return
    ctx.save()
    ctx.beginPath()
    ctx.rect(this.left, 0, this.right - this.left, height)
    ctx.clip()
    ctx.globalCompositeOperation = "lighter"
    this.sunlight(frame.time)
    for (const line of this.lines) {
      this.halo(line, now + (this.right - now) * 0.33, line.y, width * 0.86, 1.35 * unit, 0.23)
      this.halo(line, now, line.y, 1.7 * unit, this.row, 0.24)
    }
    for (const n of frame.visible) {
      const g = this.gestures.get(n)
      if (!g) continue
      this.trace(g, frame.time)
      const off = n.startSec + n.durSec
      if (
        !this.reduced.matches &&
        frame.time >= off &&
        frame.time < off + 0.24 &&
        (g.attackAfter === undefined || g.attackAfter > frame.time)
      )
        this.glint(g, frame.time, (1 - (frame.time - off) / 0.24) ** 2)
    }
    for (const n of frame.active) {
      const g = this.gestures.get(n)
      if (g) this.glint(g, frame.time)
    }
    ctx.restore()
  }
}
