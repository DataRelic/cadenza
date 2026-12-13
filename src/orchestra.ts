import { glow, noise } from "./light.ts"
import type { NoteEvent, Part, PerformanceData, Piece } from "./model.ts"
import { AFTERGLOW, type Frame } from "./music.ts"
import { addInstrument } from "./score.ts"

const clamp = (n: number) => Math.max(0, Math.min(1, n))
const tau = 2 * Math.PI
interface Desk {
  label: HTMLLIElement
  family: Part["family"]
  color: string
  sprite: HTMLCanvasElement
  median: number
  x: number
  y: number
  span: number
  bend: number
  level: number
  attack: number
  notes: NoteEvent[]
  playing: boolean
}

interface Row {
  desks: Desk[]
  depth: number
  sag: number
  width: number
}

type Scene = NonNullable<Piece["scene"]>

/** Keep the bridge between the captions and the orchestra even on a tall
 * phone. The same image transform is used for painting and lighting. */
export function auditorium(w: number, h: number, caption: number) {
  const narrow = w < 700 && h > w * 0.71
  const top = narrow
    ? Math.min(h * 0.43, caption - 2)
    : Math.max(0, Math.min(h * 0.15, (h - w * 0.63) * 0.48))
  const area = Math.max(1, h - top)
  const rows = narrow ? 4 : 2
  const seats = narrow
    ? Math.min(h * 0.48, area * 0.566)
    : Math.max(h * 0.326, Math.min(h * 0.404, h - caption - 6, w * 0.41))
  const row = seats / rows
  const size = Math.max(1, Math.min(row * 0.397, w * (narrow ? 0.07 : 0.037), 58))
  const imageHeight = (h - seats - top - (narrow ? 0.19 : 0.25) * row) / 0.56
  const imageWidth = Math.max(Math.min(w, imageHeight * 3.1), imageHeight * 2.35)
  return { narrow, top, row, size, imageWidth, imageHeight }
}

/**
 * Each desk receives one stream of notes. Upcoming notes rise from the
 * right along an arch. They crest above the instrument on the attack and
 * the trailing line lasts as long as the note. All gestures use score time.
 */
export class Orchestra {
  private ctx: CanvasRenderingContext2D
  private seating: Desk[][] = []
  private byPart = new Map<string, Desk>()
  private rows: Row[] = []
  private lights: (NonNullable<Scene["lights"]>[number] & { sprite: HTMLCanvasElement })[]
  private reduced = matchMedia("(prefers-reduced-motion: reduce)")
  private scene: HTMLImageElement
  private legend: HTMLElement
  private flare = glow("#ffb147")
  private white = glow("#fff9da")
  private horizon: number
  private embers: boolean
  private width = 0
  private height = 0
  private size = 0
  private image = { x: 0, y: 0, w: 0, h: 0 }
  private platform = document.createElement("canvas")
  private strength = new Map<Part["family"], number>()
  private roll = 0
  private tutti: { at: number; power: number }[] = []
  private captionEnd = 0

  constructor(
    canvas: HTMLCanvasElement,
    piece: Piece,
    data: PerformanceData,
    legend: HTMLElement,
    scene: HTMLImageElement,
  ) {
    const ctx = canvas.getContext("2d")
    if (!ctx || !piece.seating) throw new Error("Missing orchestral stage")
    this.ctx = ctx
    this.scene = scene
    this.legend = legend
    this.horizon = piece.scene?.lookahead ?? 1.95
    this.embers = piece.scene?.atmosphere === "embers"
    this.lights = (piece.scene?.lights ?? []).map((light) => ({ ...light, sprite: glow(light.color) }))
    for (const group of piece.seating) {
      const row: Desk[] = []
      for (const seat of group) {
        const part = piece.parts.find((p) => p.id === seat.parts[0])
        if (!part) throw new Error("Unknown instrument on stage")
        const color = part.staves[0].color
        const pitches = data.notes
          .filter((n) => seat.parts.includes(n.part))
          .map((n) => n.pitch)
          .sort((a, b) => a - b)
        const label = document.createElement("li")
        label.dataset.parts = seat.parts.join(" ")
        label.dataset.family = part.family
        label.style.setProperty("--tone", color)
        const name = document.createElement("span")
        name.textContent = seat.name
        label.append(name)
        addInstrument(label, part.instrument)
        legend.append(label)
        const desk: Desk = {
          label,
          family: part.family,
          color,
          sprite: glow(color),
          median: pitches[Math.floor(pitches.length / 2)] ?? 60,
          x: 0,
          y: 0,
          span: 0,
          bend: 0,
          level: 0,
          attack: 0,
          notes: [],
          playing: false,
        }
        for (const id of seat.parts) this.byPart.set(id, desk)
        row.push(desk)
      }
      this.seating.push(row)
    }
    // A unison surge can throw sparks off the bridge. Count each desk once
    // even if its entire chord or a second staff shares the downbeat.
    const attacks = new Map<number, Map<Desk, number>>()
    for (const n of data.notes) {
      const desk = this.byPart.get(n.part)
      if (!desk) continue
      const chord = attacks.get(n.startSec) ?? new Map<Desk, number>()
      chord.set(desk, Math.max(n.velocity, chord.get(desk) ?? 0))
      attacks.set(n.startSec, chord)
    }
    const players = this.seating.flat().length
    for (const [at, chord] of attacks) {
      const dynamic = Array.from(chord.values()).reduce((a, b) => a + b, 0) / chord.size
      const power = clamp(4 * (chord.size / players - 0.6)) * clamp((dynamic - 85) / 38) ** 1.35
      if (power > 0.045) this.tutti.push({ at, power })
    }
  }

  resize(w: number, h: number, scale: number) {
    this.width = w
    this.height = h
    const canvas = this.ctx.canvas
    this.platform.width = canvas.width = Math.round(w * scale)
    this.platform.height = canvas.height = Math.round(h * scale)
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0)
    const floor = this.platform.getContext("2d")
    if (!floor) throw new Error("Missing orchestra floor")
    floor.setTransform(scale, 0, 0, scale, 0, 0)
    const caption =
      this.legend.parentElement?.querySelector(".work")?.getBoundingClientRect().bottom ?? 0
    this.captionEnd = caption
    const { narrow, top, row, size, imageWidth, imageHeight } = auditorium(w, h, caption)
    this.size = size
    this.image = { x: (w - imageWidth) / 2, y: top, w: imageWidth, h: imageHeight }
    const mask = []
    if (top > 0) mask.push("linear-gradient(transparent, black 7%)")
    if (imageWidth < w) mask.push("linear-gradient(90deg, transparent, black 14% 86%, transparent)")
    Object.assign(this.scene.style, {
      width: `${imageWidth}px`,
      height: `${imageHeight}px`,
      left: `${this.image.x}px`,
      top: `${top}px`,
      maskImage: mask.join(",") || "none",
      maskComposite: "intersect",
    })
    const bands = narrow
      ? this.seating
          .flatMap((group) => {
            const middle = Math.ceil(group.length / 2)
            const change = group.findIndex((d) => d.family !== group[0].family)
            const split = change > 0 && Math.max(change, group.length - change) <= 5 ? change : middle
            return [group.slice(0, split), group.slice(split)]
          })
          .filter((band) => band.length)
      : this.seating
    const longest = Math.max(...bands.map((b) => b.length))
    const font = narrow
      ? Math.max(8.7, Math.min(14, (w / longest) * 0.133, row * 0.237))
      : Math.min(21, Math.max(9, Math.min((w / longest) * 0.139, row * 0.164, (w + h) * 0.0076)))
    this.legend.style.setProperty("--instrument", `${size}px`)
    this.legend.style.setProperty("--name-size", `${font}px`)
    this.rows = bands.map((desks, i) => {
      const depth = h - row * (bands.length - i - 0.38)
      const width = w * (narrow ? Math.max(0.69, (0.985 * desks.length) / longest) : i ? 0.958 : 0.855)
      const sag = row * (narrow ? 0.085 : i ? 0.342 : 0.272)
      for (const [j, d] of desks.entries()) {
        const u = (j + 0.5) / desks.length - 0.5
        d.x = 0.5 * w + u * width
        d.y = depth - sag * 4 * u * u
        d.bend = (-8 * u * sag) / width
        d.span = Math.min((width / desks.length) * 0.465, row * 0.765)
        d.label.style.left = `${d.x}px`
        d.label.style.top = `${d.y}px`
      }
      return { desks, depth, width, sag }
    })
    for (const tier of this.rows) this.terrace(floor, tier)
  }

  private terrace(ctx: CanvasRenderingContext2D, row: Row) {
    const { width, depth, sag, desks } = row
    const x = (this.width - width) / 2
    const y = depth + this.size * 0.57
    const line = ctx.createLinearGradient(x, 0, x + width, 0)
    for (const [stop, alpha] of [
      [0, "00"],
      [0.09, "70"],
      [0.5, "51"],
      [0.91, "70"],
      [1, "00"],
    ] as const)
      line.addColorStop(stop, `#eab978${alpha}`)
    ctx.strokeStyle = line
    ctx.lineWidth = Math.max(0.65, this.size * 0.024)
    ctx.beginPath()
    ctx.moveTo(x, y - sag)
    ctx.quadraticCurveTo(this.width / 2, y + sag, x + width, y - sag)
    ctx.stroke()
    for (const d of desks) {
      ctx.fillStyle = d.color
      ctx.globalAlpha = 0.88
      ctx.beginPath()
      ctx.ellipse(d.x, d.y + this.size * 0.57, this.size * 0.074, this.size * 0.038, 0, 0, tau)
      ctx.fill()
      ctx.globalAlpha = 0.26
      this.flash(ctx, d.sprite, d.x, d.y + this.size * 0.57, d.span * 0.95, this.size * 0.22)
      ctx.globalAlpha = 1
    }
  }

  private flash(
    ctx: CanvasRenderingContext2D,
    sprite: HTMLCanvasElement,
    x: number,
    y: number,
    rx: number,
    ry: number,
  ) {
    ctx.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2)
  }

  /** Reduce the score to light and impact without retaining any previous frame. */
  private listen(frame: Frame) {
    this.roll = 0
    this.strength.clear()
    for (const row of this.rows)
      for (const d of row.desks) {
        d.level = 0
        d.attack = 0
        d.notes.length = 0
      }
    for (const n of frame.visible) {
      const d = this.byPart.get(n.part)
      if (!d) continue
      d.notes.push(n)
      const age = frame.time - n.startSec
      if (age < 0) continue
      const pressure =
        (n.velocity + ((n.endVelocity ?? n.velocity) - n.velocity) * clamp(age / n.durSec)) / 127
      const fall = clamp(1 - Math.max(0, age - n.durSec) / AFTERGLOW) ** 2
      d.attack = Math.max(d.attack, clamp(1 - age / 0.38) ** 2 * pressure)
      d.level = Math.max(d.level, fall * pressure)
      if (n.technique === "roll") this.roll = Math.max(this.roll, fall * pressure)
    }
    for (const row of this.rows)
      for (const d of row.desks) {
        const playing = d.notes.some(
          (n) => frame.time >= n.startSec && frame.time < n.startSec + n.durSec,
        )
        if (playing !== d.playing) {
          d.playing = playing
          d.label.toggleAttribute("data-playing", playing)
        }
        const total = this.strength.get(d.family) ?? 0
        this.strength.set(d.family, total + (d.level + 0.32 * d.attack) * 0.32)
      }
  }

  private hall(time: number) {
    const { ctx, image, white, flare } = this
    const reduced = this.reduced.matches
    const force = Array.from(this.strength.values()).reduce((a, b) => a + b, 0) / 4
    for (const light of this.lights) {
      const x = image.x + light.x * image.w
      const y = image.y + light.y * image.h
      const radius = image.w * light.radius
      const local = light.family ? (this.strength.get(light.family) ?? 0) : force * 0.4
      const brightness = clamp(local * 0.84 + this.roll * (light.family === "brass" ? 0.57 : 0.45))
      ctx.globalAlpha = (reduced ? 0.29 : 0.68) * brightness
      this.flash(ctx, light.sprite, x, y, radius, radius * 0.77)
      if (light.kind === "jewel" && !reduced) {
        ctx.globalAlpha = clamp(brightness * (0.35 + 0.3 * force + 0.22 * this.roll))
        this.flash(ctx, white, x, y, radius * 1.72, radius * 0.076)
        this.flash(ctx, white, x, y, radius * 0.082, radius * 0.85)
      }
      if (light.kind === "point" && brightness > 0.01) {
        ctx.globalAlpha = brightness * (reduced ? 0.44 : 1)
        this.flash(ctx, flare, x, y, radius * 0.46, radius * 0.16)
        this.flash(ctx, white, x, y, radius * 0.235, radius * 0.076)
      }
    }
    if (reduced || !this.embers) return
    // A long roll brings light up from beneath the bridge. The reflected
    // fan is strongest when the rest of the orchestra has fallen away.
    const heart = this.lights.find((l) => l.kind === "arch")
    if (heart) {
      const x = image.x + heart.x * image.w
      const y = image.y + (heart.y + 0.09) * image.h
      for (const strike of this.tutti) {
        const t = (time - strike.at) / 1.12
        if (t >= 0 && t < 1) this.fountain(x, y, t, strike.power)
      }
      ctx.globalAlpha = clamp(this.roll * (0.89 - 0.68 * clamp(force)))
      this.flash(ctx, flare, x, y, image.h * 0.38, image.h * 0.127)
      this.flash(ctx, white, x, y, image.h * 0.24, image.h * 0.009)
      ctx.globalAlpha *= 0.28
      this.flash(ctx, flare, x, y + image.h * 0.13, image.h * 0.35, image.h * 0.32)
    }
    const heat = clamp(0.18 + force * 0.51 + this.roll * 0.49)
    const count = Math.floor(Math.min(155, this.width * 0.085))
    for (let i = 1; i <= count; i++) {
      const progress = (noise(i + 180) + time * (0.09 + 0.16 * noise(i + 311))) % 1
      const u = noise(i)
      const x = this.width * u + this.size * (0.4 * Math.sin(i + time * 0.91) + progress * progress)
      const y = image.y + image.h * (0.603 - progress * (0.09 + 0.32 * noise(i + 67)))
      if ((u < 0.36 || u > 0.64) && y < this.captionEnd + 8) continue
      const r = this.size * (0.013 + 0.033 * noise(i + 151))
      ctx.globalAlpha = clamp(
        heat * 1.35 * Math.sin(progress * Math.PI) * (0.78 + 0.18 * Math.sin(i * 9 + time * 5)),
      )
      this.flash(ctx, flare, x, y, r * 3.2, r * 3.2)
      ctx.fillStyle = "#ffe192"
      ctx.fillRect(x - r * 0.45, y - r * 0.84, r, r * 1.68)
    }
  }

  private fountain(x: number, y: number, t: number, power: number) {
    const { ctx, image, flare } = this
    const h = image.h
    const fade = (1 - t) ** 1.65 * power
    ctx.globalAlpha = 0.78 * fade
    this.flash(ctx, flare, x, y, h * (0.41 + 0.38 * t), h * 0.09)
    this.flash(ctx, this.white, x, y, h * (0.25 + 0.32 * t), h * 0.009)
    // Light runs along the line of the bridge and catches flecks of gold
    // at its edges. Short parabolic flights leave the centre silhouette clear.
    for (const side of [-1, 1]) {
      const edge = x + side * h * (0.035 + 0.62 * (1 - (1 - t) ** 2))
      this.flash(ctx, flare, edge, y, h * 0.13, h * 0.055)
      for (let i = 1; i <= 53; i++) {
        const seed = i * 7 + side
        const u = (t - noise(seed + 37) * 0.13) * 1.2
        if (u <= 0 || u >= 1) continue
        const run = 0.045 + noise(seed + 18) * 0.29 + u * (0.21 + noise(seed + 11) * 0.23)
        const lift = u * (0.26 + noise(seed) * 0.57 - u * 0.77)
        const r = h * (0.0011 + 0.003 * noise(seed + 4))
        ctx.globalAlpha = clamp(fade * 2 * (1 - u))
        const px = x + side * h * run
        const py = y - h * lift
        this.flash(ctx, flare, px, py, 4 * r, 4 * r)
        ctx.fillStyle = "#fff4b8"
        ctx.fillRect(px - r * 0.45, py - r, r, 2 * r)
      }
    }
  }

  private crest(d: Desk, n: NoteEvent, time: number) {
    const { ctx, size: s } = this
    const ahead = n.startSec - time
    const end = ahead + n.durSec
    const pitch = clamp((n.pitch - d.median) / 25 + 0.5)
    const high = s * (0.627 + 0.32 * pitch)
    const peak = d.y - high
    const span = d.span
    const x = (t: number) =>
      span * Math.sin(1.48 * Math.max(-1, Math.min(1, t / (t < 0 ? AFTERGLOW : this.horizon))))
    const y = (dx: number) => peak + dx * d.bend + high * 0.95 * (dx / span) ** 2
    const a = x(ahead)
    const b = x(end)
    const opacity = clamp(1 - Math.max(0, ahead) / this.horizon) ** 0.93 * clamp(1 + end / AFTERGLOW)
    if (opacity < 0.02) return
    // Quadratic Bezier control at the intersection of the two tangents.
    const middle = (a + b) / 2
    const r = s * (0.031 + (0.019 * n.velocity) / 127)
    const pen = (width: number, alpha: number, color: string) => {
      ctx.strokeStyle = color
      ctx.globalAlpha = opacity * alpha
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(d.x + a, y(a))
      ctx.quadraticCurveTo(d.x + middle, 2 * y(middle) - 0.5 * (y(a) + y(b)), d.x + b, y(b))
      ctx.stroke()
    }
    pen(r * 3.7, 0.15, d.color)
    pen(Math.max(1, r * 0.97), 0.88, d.color)
    ctx.globalAlpha = opacity
    this.flash(ctx, d.sprite, d.x + a, y(a), r * 3.4, r * 3.4)
    ctx.fillStyle = "#fffbe8"
    ctx.beginPath()
    ctx.arc(d.x + a, y(a), r * 0.71, 0, tau)
    ctx.fill()
  }

  private strike(d: Desk, time: number) {
    const { ctx, size: s } = this
    const y = d.y + s * 0.57
    ctx.globalAlpha = 0.4 * d.level
    this.flash(ctx, d.sprite, d.x, d.y, s * 1.6, s * 1.46)
    ctx.globalAlpha = 0.84 * d.level
    this.flash(ctx, d.sprite, d.x, y, d.span, s * 0.33)
    ctx.globalAlpha = d.level
    this.flash(ctx, this.white, d.x, y, s * 0.57, s * 0.11)
    if (this.reduced.matches) return
    const top = d.y - s * 0.76
    ctx.globalAlpha = d.attack
    this.flash(ctx, d.sprite, d.x, top, s * 0.92, s * 0.29)
    this.flash(ctx, this.white, d.x, top, s * 0.16, s * 0.51)
    this.flash(ctx, this.white, d.x, top, s * 0.47, s * 0.105)
    const played = d.notes.findLast((n) => n.startSec <= time)
    if (!played) return
    const age = time - played.startSec
    const t = age / 0.56
    if (t >= 1) return
    ctx.lineWidth = Math.max(0.68, s * 0.032)
    ctx.strokeStyle = d.color
    ctx.globalAlpha = ((1 - t) ** 2 * played.velocity) / 127
    ctx.beginPath()
    if (d.family === "percussion") {
      ctx.ellipse(d.x, y, d.span * (0.4 + t * 0.84), s * (0.12 + t * 0.3), d.bend, 0, tau)
    } else if (d.family === "brass") {
      for (let i = -2; i <= 2; i++) {
        const angle = i * 0.31
        ctx.moveTo(d.x + s * 0.7 * Math.sin(angle), d.y - s * 0.7 * Math.cos(angle))
        const length = s * (1.12 - 0.13 * Math.abs(i) + t * 0.51)
        ctx.lineTo(d.x + length * Math.sin(angle), d.y - length * Math.cos(angle))
      }
    } else if (d.family === "strings") {
      const v = d.span * (0.27 + t * 0.59)
      ctx.moveTo(d.x - v, y - d.bend * v)
      ctx.quadraticCurveTo(d.x, y - (1 - t) * Math.sin(t * 23) * s * 0.23, d.x + v, y + d.bend * v)
    } else {
      ctx.ellipse(d.x, top, s * (0.16 + t * 0.31), s * (0.18 + t * 0.37), -0.25, 0.35, 5.86)
    }
    ctx.stroke()
    ctx.fillStyle = d.color
    for (let i = 0; i < 6; i++) {
      const seed = played.pitch + i * 13 + played.measure * 0.31
      const run = (noise(seed) - 0.5) * t * 2.7
      const lift = (0.38 + noise(seed + 67)) * t - 0.49 * t * t
      const r = s * 0.052 * (1 - t)
      ctx.globalAlpha = (1 - t) * 0.92
      ctx.fillRect(d.x + run * s - r / 2, top - lift * s - r / 2, r, r)
    }
  }

  draw(frame: Frame) {
    const { ctx } = this
    this.listen(frame)
    ctx.clearRect(0, 0, this.width, this.height)
    ctx.drawImage(this.platform, 0, 0, this.width, this.height)
    ctx.globalCompositeOperation = "lighter"
    ctx.lineCap = "round"
    this.hall(frame.time)
    for (const row of this.rows)
      for (const desk of row.desks) {
        if (desk.level > 0) this.strike(desk, frame.time)
        if (!this.reduced.matches) for (const n of desk.notes) this.crest(desk, n, frame.time)
      }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = "source-over"
  }
}
