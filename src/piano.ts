import { FIRST_KEY, type Frame, type Key, pianoKeys } from "./music.ts"

const RELEASE_SECONDS = 0.16

type Painter = CanvasRenderingContext2D
type Stop = [number, string]
type Light = { key: Key; color: string; strength: number; flash: number }

function gradient(ramp: CanvasGradient, ...stops: Stop[]) {
  for (const [at, color] of stops) ramp.addColorStop(at, color)
  return ramp
}

function layer(width: number, height: number, scale: number) {
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Unable to create piano surface")
  ctx.scale(canvas.width / width, canvas.height / height)
  return ctx
}

/** Two cached layers keep the shadows of raised keys on top of lit ivory. */
export class Piano {
  private readonly ctx: Painter
  private readonly colors: Map<number, string>
  private whites?: Painter
  private blacks?: Painter
  private keys: Key[] = []
  private width = 0
  private height = 0
  private rail = 0
  private scale = 0
  private previous: Light[] = []

  constructor(canvas: HTMLCanvasElement, colors: Map<number, string>) {
    const ctx = canvas.getContext("2d", { alpha: false })
    if (!ctx) throw new Error("Unable to draw the piano")
    this.ctx = ctx
    this.colors = colors
  }

  resize(width: number, height: number, dpr: number): void {
    if (width <= 0 || height <= 0 || dpr <= 0) return
    if (width === this.width && height === this.height && dpr === this.scale) return
    this.width = width
    this.height = height
    this.scale = dpr
    this.rail = Math.min(6, height * 0.25, Math.max(3, height * 0.045))
    this.keys = pianoKeys(width)
    this.whites = layer(width, height, dpr)
    this.blacks = layer(width, height, dpr)
    const { whites, blacks, ctx, rail } = this
    ctx.canvas.width = whites.canvas.width
    ctx.canvas.height = whites.canvas.height

    whites.fillStyle = "#181512"
    whites.fillRect(0, 0, width, height)
    for (const key of this.keys) {
      if (key.black) this.ebony(blacks, key)
      else this.ivory(whites, key)
    }
    whites.fillStyle = gradient(
      whites.createLinearGradient(0, 0, 0, rail),
      [0, "#8f6031"],
      [0.18, "#ffde96"],
      [0.34, "#c89a5c"],
      [0.48, "#241811"],
      [0.6, "#140b09"],
      [0.72, "#943429"],
      [1, "#501918"],
    )
    whites.fillRect(0, 0, width, rail)
    this.previous = []
    ctx.drawImage(whites.canvas, 0, 0)
    ctx.drawImage(blacks.canvas, 0, 0)
  }

  draw(frame: Frame): void {
    if (!this.whites || !this.blacks) return
    const lights: Light[] = []
    for (const note of frame.visible) {
      const age = frame.time - note.startSec
      const released = frame.time - (note.startSec + note.durSec)
      if (age < 0 || released >= RELEASE_SECONDS) continue
      const key = this.keys[note.pitch - FIRST_KEY]
      const color = this.colors.get(note.staff)
      if (!key || !color) continue
      const strength = released < 0 ? 1 : 0.44 * (1 - released / RELEASE_SECONDS) ** 2
      const flash = Math.max(0, 1 - age / 0.22) ** 2 * (0.5 + note.velocity / 127)
      const prior = lights.findIndex((l) => l.key === key)
      if (prior >= 0) {
        // A re-strike replaces its old glow. A release never masks a held note.
        if (lights[prior].strength > strength) continue
        lights.splice(prior, 1)
      }
      lights.push({ key, color, strength, flash })
    }
    if (
      lights.length === this.previous.length &&
      lights.every(({ key, color, strength, flash }, i) => {
        const old = this.previous[i]
        return old.key === key && old.color === color && old.strength === strength && old.flash === flash
      })
    ) {
      return
    }
    const { ctx, width, height } = this
    // Repaint the changed span, including the old reflections after a seek.
    const centers = this.previous.concat(lights).map((l) => l.key.center)
    const margin = this.keys[0].width * 2.5
    const sx = ctx.canvas.width / width
    const left = Math.floor((Math.min(...centers) - margin) * sx)
    const right = Math.ceil((Math.max(...centers) + margin) * sx)
    this.previous = lights
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, 0, right - left, ctx.canvas.height)
    ctx.clip()
    ctx.scale(sx, ctx.canvas.height / height)
    ctx.drawImage(this.whites.canvas, 0, 0, width, height)
    for (const light of lights) {
      if (light.key.black) continue
      ctx.globalAlpha = light.strength
      this.ivory(ctx, light.key, light.color)
    }
    ctx.globalAlpha = 1
    ctx.drawImage(this.blacks.canvas, 0, 0, width, height)
    for (const light of lights) {
      if (!light.key.black) continue
      ctx.globalAlpha = light.strength
      this.ebony(ctx, light.key, light.color)
    }
    ctx.globalAlpha = 1
    for (const light of lights) this.reflection(light)
    ctx.restore()
  }

  private ivory(ctx: Painter, key: Key, color?: string) {
    const gap = Math.min(1.95, key.width * 0.058)
    const x = key.x + gap / 2
    const w = key.width - gap
    const y = this.rail
    const bottom = this.height * 0.984
    const lip = this.height * (color ? 0.95 : 0.917)
    const radius = Math.max(0.35, w * 0.065)
    ctx.beginPath()
    ctx.roundRect(x, lip - radius, w, bottom - lip + radius, [0, 0, radius, radius])
    ctx.fillStyle = gradient(
      ctx.createLinearGradient(0, lip, 0, bottom),
      [0, "#917d64"],
      [0.18, color ?? "#ccbaa0"],
      [0.82, color ? "#a99c83" : "#afa086"],
      [1, "#574937"],
    )
    ctx.fill()
    ctx.beginPath()
    ctx.roundRect(x, y, w, lip - y, [0, 0, radius, radius])
    ctx.fillStyle =
      color ??
      gradient(
        ctx.createLinearGradient(0, y, 0, lip),
        [0, "#91806a"],
        [0.08, "#cdbda7"],
        [0.38, "#e5d9c7"],
        [0.6, "#efe5d6"],
        [0.82, "#fffaf0"],
        [0.96, "#f3ebdc"],
        [1, "#fff9ec"],
      )
    ctx.fill()
    if (color) {
      ctx.fillStyle = gradient(
        ctx.createLinearGradient(0, y, 0, lip),
        [0, "#fffbe7"],
        [0.21, "#fffdf538"],
        [0.45, "#ffffff0b"],
        [0.79, "#fff9e26b"],
        [0.95, "#f5d2b03a"],
        [1, "#ffffffaa"],
      )
      ctx.fill()
    }
    ctx.fillStyle = gradient(
      ctx.createLinearGradient(x, 0, x + w, 0),
      [0, "#2a170e46"],
      [0.046, "#ffffff28"],
      [0.18, "#ffffff00"],
      [0.79, "#472c0d00"],
      [0.95, "#472c0d0f"],
      [1, "#291e1466"],
    )
    ctx.fill()
  }

  private ebony(ctx: Painter, key: Key, color?: string) {
    const { x, width: w } = key
    const y = this.rail
    const bottom = this.height * (color ? 0.648 : 0.626)
    const bevel = bottom - this.height * (color ? 0.054 : 0.077)
    const rim = w * 0.078
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, w, bottom - y, [0, 0, rim, rim])
    if (!color) {
      ctx.shadowColor = "#1e1309a6"
      ctx.shadowBlur = w * 0.38 * this.scale
      ctx.shadowOffsetY = this.height * 0.025 * this.scale
    }
    ctx.fillStyle = gradient(
      ctx.createLinearGradient(0, bevel, 0, bottom),
      [0, "#363236"],
      [0.18, color ? `${color}55` : "#111014"],
      [0.7, "#07070b"],
      [1, "#161415"],
    )
    ctx.fill()
    ctx.restore()
    ctx.fillStyle = gradient(
      ctx.createLinearGradient(x, 0, x + w, 0),
      [0, "#080910"],
      [0.082, "#52525b"],
      [0.16, "#131520"],
      [0.85, "#161922"],
      [0.94, "#3d3d44"],
      [1, "#08080a"],
    )
    ctx.fillRect(x, y, w, bevel - y)
    ctx.fillStyle =
      color ??
      gradient(
        ctx.createLinearGradient(0, y, 0, bevel),
        [0, "#08090f"],
        [0.14, "#1c202c"],
        [0.46, "#11131c"],
        [0.77, "#15171e"],
        [0.94, "#22242d"],
        [1, "#353440"],
      )
    ctx.beginPath()
    ctx.roundRect(x + rim, y, w - 2 * rim, bevel - y, [0, 0, rim, rim])
    ctx.fill()
    if (color) {
      ctx.fillStyle = gradient(
        ctx.createLinearGradient(0, y, 0, bottom),
        [0, "#fffee6"],
        [0.36, "#ffffff10"],
        [0.94, "#28120d4d"],
        [1, "#29170884"],
      )
      ctx.fill()
    }
    ctx.fillStyle = color ? "#ffffffad" : "#c2b9ae48"
    ctx.fillRect(x + rim, bevel - 0.75, w - 2 * rim, 0.75)
  }

  private reflection({ key, color, strength, flash }: Light) {
    const { ctx, height, rail } = this
    ctx.save()
    ctx.globalCompositeOperation = "screen"
    ctx.globalAlpha = strength
    ctx.translate(key.center, rail)
    ctx.scale(this.keys[0].width * (1.3 + flash * 0.6), height * (0.32 + flash * 0.34))
    ctx.fillStyle = gradient(
      ctx.createRadialGradient(0, 0, 0, 0, 0, 1),
      [0, "#ffffed"],
      [0.19, `${color}bd`],
      [0.49, `${color}46`],
      [1, `${color}00`],
    )
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
}
