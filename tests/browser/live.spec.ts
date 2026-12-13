import { expect, test } from "@playwright/test"
import type { CatalogueEntry, PerformanceData, ScorePage } from "../../src/model.ts"

test("the complete score stays on the audio hardware clock", async ({ page, request, browserName }) => {
  test.skip(process.env.FULL_PLAYBACK !== "1", "Run via pnpm test:performance")
  const catalog: CatalogueEntry[] = await (await request.get("/catalog.json")).json()
  const slug = process.env.CADENZA_PIECE || catalog[0].slug
  const entry = catalog.find((e) => e.slug === slug)
  if (!entry) throw new Error(`Unknown performance ${slug}`)
  test.setTimeout(Math.ceil(entry.durationSec * 1000) + 65000)
  const data: PerformanceData = await (await request.get(entry.events)).json()
  const systems: ScorePage[] = await (await request.get(entry.layouts[4])).json()
  // Tied notes can span multiple heads, and each set of bow changes or
  // trill notes can share one head. Measure the first light of every glyph.
  // Only the four staves selected for this passage are printed. Count from
  // the manifest independently of the stage and the generated SVG.
  const heads = new Map(
    data.notes.flatMap((n) => {
      const staves = entry.piece.analysis.find((cue) => cue.to >= n.measure)?.staves
      return staves && !staves.includes(n.part) ? [] : n.glyphs.map((g) => [g.id, g.startSec] as const)
    }),
  )
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto(`/?piece=${slug}`)
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible()
  // Subscribe before clicking. A round trip through the test runner after
  // playback starts can miss the first frames and overstate their latency.
  const monitor = page.evaluate(
    async ({ glyphs, durationSec, browserName }) => {
      const { context, when } = await new Promise<{ context: AudioContext; when: number }>((resolve) => {
        const wrapped = AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0, duration) {
          const result = wrapped.call(this, when, offset, duration)
          resolve({ context: this.context as AudioContext, when })
          return result
        }
      })
      const slider = document.querySelector<HTMLInputElement>("#seek") as HTMLInputElement
      const button = document.querySelector<HTMLButtonElement>("#toggle") as HTMLButtonElement
      const firstHeads = new Map(glyphs)
      const played = new Set<string>()
      const pages = new Set<string>()
      const frames: number[] = []
      const drift: number[] = []
      const latency: number[] = []
      let slowest = { onset: 0, lagMs: 0 }
      let previous = -1
      let previousTime = -1
      let reverse = 0
      const start = performance.now()
      const sample = (timestamp: number) => {
        const timer = slider.valueAsNumber
        const now = performance.now()
        const { performanceTime, contextTime } = context.getOutputTimestamp()
        // Firefox gives us currentTime minus the device delay directly.
        // A stale timestamp on WebKit leaves only the latency estimate.
        const clock =
          browserName !== "firefox" &&
          contextTime !== undefined &&
          performanceTime !== undefined &&
          performanceTime > 0 &&
          Math.abs(now - performanceTime) < 250
            ? Math.min(context.currentTime, contextTime + (now - performanceTime) / 1000)
            : context.currentTime - (context.baseLatency || 0) - (context.outputLatency || 0)
        const actual = clock - when
        if (previous > 0) frames.push(timestamp - previous)
        if (timer + 0.001 < previousTime) reverse++
        previous = timestamp
        previousTime = timer
        if (actual > 0.1 && actual < durationSec - 0.1) drift.push(Math.abs(timer - actual) * 1000)
        const from = document.getElementById("engraving")?.dataset.from
        if (from) pages.add(from)
        for (const node of document.querySelectorAll(".note.sounding")) {
          const onset = firstHeads.get(node.id)
          if (onset !== undefined && !played.has(node.id)) {
            played.add(node.id)
            if (onset > 0) {
              const lagMs = (actual - onset) * 1000
              latency.push(lagMs)
              if (lagMs > slowest.lagMs) slowest = { onset, lagMs }
            }
          }
        }
      }
      await new Promise<void>((resolve) => {
        function check(timestamp: number) {
          sample(timestamp)
          if (
            button.dataset.status === "playing" &&
            performance.now() - start < (durationSec + 15) * 1000
          )
            requestAnimationFrame(check)
          else resolve()
        }
        requestAnimationFrame(check)
      })
      function stats(values: number[]) {
        values.sort((a, b) => a - b)
        const at = (p: number) => Number(values[Math.floor((values.length - 1) * p)]?.toFixed(2))
        return { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) }
      }
      return {
        status: button.dataset.status,
        seen: played.size,
        pages: [...pages],
        duration: slider.valueAsNumber,
        fps: Number(((1000 * frames.length) / (performance.now() - start)).toFixed(1)),
        frameMs: stats(frames),
        clockErrorMs: stats(drift),
        firstLitFrameMs: stats(latency),
        slowestOnset: slowest.onset,
        reverse,
      }
    },
    { glyphs: [...heads], durationSec: data.durationSec, browserName },
  )
  await page.getByRole("button", { name: "Play", exact: true }).click()
  await expect(page.locator("#toggle")).toHaveAttribute("data-status", "playing", { timeout: 30000 })
  const report = await monitor
  console.log("Full performance", JSON.stringify(report))
  expect(errors).toEqual([])
  expect(report.status).toBe("ended")
  expect(report.duration).toBeCloseTo(data.durationSec, 3)
  expect(report.pages).toEqual(systems.map((p) => String(p.from)))
  expect(report.seen).toBe(heads.size)
  expect(report.reverse).toBe(0)
  expect(report.clockErrorMs.p95).toBeLessThan(17)
  expect(report.firstLitFrameMs.p95).toBeLessThan(25)
  expect(report.fps).toBeGreaterThan(54)
})
