export function noise(n: number) {
  const value = Math.sin(n * 488.927) * 43758.5453
  return value - Math.floor(value)
}

export function glow(color: string) {
  const disk = document.createElement("canvas")
  disk.width = disk.height = 128
  const ctx = disk.getContext("2d")
  if (!ctx) throw new Error("Missing canvas context")
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [stop, opacity] of [
    [0, "ff"],
    [0.14, "cb"],
    [0.4, "56"],
    [0.75, "0d"],
    [1, "00"],
  ] as const) {
    gradient.addColorStop(stop, color + opacity)
  }
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  return disk
}
