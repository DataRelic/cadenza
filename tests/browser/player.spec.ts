import { expect, type Page, test } from "@playwright/test"
import type { CatalogueEntry, PerformanceData } from "../../src/model.ts"

async function open(page: Page) {
  await page.goto("/?piece=bwv-846")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Prelude in C Major")
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "1")
  await page.evaluate(() => document.fonts.ready)
}

async function seek(page: Page, t: number) {
  await page.locator("#seek").evaluate((input: HTMLInputElement, t) => {
    input.value = String(t)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  }, t)
}

async function seconds(page: Page) {
  return page.locator("#seek").evaluate((input: HTMLInputElement) => input.valueAsNumber)
}

test("initial display is silent, local, and works before loading the audio", async ({
  page,
  baseURL,
}) => {
  const assets: string[] = []
  page.on("request", (r) => assets.push(r.url()))
  await open(page)
  expect(assets.filter((url) => url.endsWith(".mp3"))).toEqual([])
  expect(
    assets.filter(
      (url) => !url.startsWith(new URL(baseURL as string).origin) && !url.startsWith("data:"),
    ),
  ).toEqual([])
  expect(await seconds(page)).toBe(0)
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible()
  await expect(page.locator("#notation .measure")).toHaveCount(4)
  await expect(page.locator("#notation .sounding")).toHaveCount(1)
  await page.getByRole("button", { name: "Next passage" }).click()
  await expect(page.locator("#range")).toHaveText("Measures 5–8")
  await page.getByRole("button", { name: "Previous passage" }).click()
  expect(await seconds(page)).toBe(0)
  await page.locator("#program").click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await expect(page.getByRole("navigation").getByRole("button")).toHaveCount(9)
  await page.locator("summary").click()
  await expect(page.getByRole("link", { name: /Salamander/ })).toBeVisible()
  await page.getByRole("button", { name: /Pedal point/ }).click()
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(page.locator("#range")).toHaveText("Measures 25–28")
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "25")
  expect(assets.filter((url) => url.endsWith(".mp3"))).toEqual([])
})

test("fixed times light the correct ivory, ebony and engraved heads", async ({ page, request }) => {
  const [entry]: CatalogueEntry[] = await (await request.get("/catalog.json")).json()
  const data: PerformanceData = await (await request.get(entry.events)).json()
  await open(page)
  for (const [time, pitches] of [
    [0, [60]],
    [0.8, [60, 64, 72]],
    [19.01, [60, 62, 66]],
    [85.2, [43, 53, 62]],
    [125, [36, 48, 64, 67, 72]],
    [1, [60, 64, 76]],
  ] as const) {
    const sounding = data.notes.filter((n) => n.startSec <= time && n.startSec + n.durSec > time)
    expect(sounding.map((n) => n.pitch)).toEqual(pitches)
    const expected = sounding.flatMap((n) =>
      n.glyphs.filter((g) => g.startSec <= time && time < g.endSec).map((g) => g.id),
    )
    await seek(page, time)
    const actual = await page
      .locator("#notation .sounding")
      .evaluateAll((nodes) => nodes.map((el) => el.id))
    expect(actual.sort()).toEqual(expected.sort())
    const colors = await page.evaluate((keys) => {
      const canvas = document.getElementById("piano") as HTMLCanvasElement
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
      // An independent A0-based scan counts naturals to the left of the sampled key.
      const naturals = [0, 2, 4, 5, 7, 9, 11]
      return keys.map((midi) => {
        const ivory = naturals.includes(midi % 12)
        let n = 0
        for (let key = 21; key < midi; key++) if (naturals.includes(key % 12)) n++
        const x = ((n + (ivory ? 0.5 : 0)) * canvas.width) / 52
        return Array.from(ctx.getImageData(x, canvas.height * (ivory ? 0.77 : 0.43), 1, 1).data)
      })
    }, pitches)
    for (const [i, [r, g, b]] of colors.entries()) {
      if (sounding[i].staff === 2) expect(b - r).toBeGreaterThan(45)
      else expect(r - b).toBeGreaterThan(50)
      expect(g).toBeGreaterThan(115)
    }
  }
  await seek(page, data.durationSec)
  await expect(page.locator(".sounding")).toHaveCount(0)
  await expect(page.locator("#toggle")).toHaveAccessibleName("Play again")
})

test("the cursor crosses every engraved head on all three layouts", async ({ page, request }) => {
  test.setTimeout(60000)
  const [entry]: CatalogueEntry[] = await (await request.get("/catalog.json")).json()
  const data: PerformanceData = await (await request.get(entry.events)).json()
  const glyphs = data.notes.flatMap((note) => note.glyphs).sort((a, b) => a.startSec - b.startSec)
  await open(page)
  for (const [width, height, count] of [
    [2048, 800, 4],
    [768, 1024, 2],
    [390, 844, 1],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator("#notation .measure")).toHaveCount(count)
    const worst = await page.evaluate((glyphs) => {
      const slider = document.querySelector<HTMLInputElement>("#seek")
      const cursor = document.getElementById("cursor")
      if (!slider || !cursor) throw Error("Missing live score controls")
      let worst = { id: "", pixels: 0 }
      for (const { id, startSec } of glyphs) {
        slider.value = String(startSec + 0.00001)
        slider.dispatchEvent(new Event("input", { bubbles: true }))
        const note = document.getElementById(id)
        const head = note?.querySelector(".notehead")?.getBoundingClientRect()
        if (!head || !note?.classList.contains("sounding"))
          throw Error(`Missing active notehead ${id} at ${startSec}s`)
        const line = cursor.getBoundingClientRect()
        const pixels = Math.abs(head.x + head.width / 2 - line.x - line.width / 2)
        if (pixels > worst.pixels) worst = { id, pixels }
      }
      slider.value = "0"
      slider.dispatchEvent(new Event("input", { bubbles: true }))
      return worst
    }, glyphs)
    expect(worst.pixels, `${width} × ${height} at ${worst.id}`).toBeLessThan(1)
  }
})

test("play, pause, real pointer scrubbing, repeat, end and replay", async ({ page }) => {
  let audioRequests = 0
  page.on("request", (req) => {
    if (req.url().endsWith(".mp3")) audioRequests++
  })
  await open(page)
  const toggle = page.locator("#toggle")
  await toggle.click()
  await expect(toggle).toHaveAccessibleName("Pause")
  await expect.poll(() => seconds(page)).toBeGreaterThan(0.31)
  await toggle.click()
  const paused = await seconds(page)
  await page.waitForTimeout(140)
  expect(await seconds(page)).toEqual(paused)
  const slider = page.locator("#seek")
  const bounds = await slider.boundingBox()
  if (!bounds) throw Error("No seek bar")
  await slider.click({ position: { x: bounds.width / 2, y: bounds.height / 2 } })
  expect(await seconds(page)).toBeCloseTo(66.4, 0)
  await expect(toggle).toHaveAccessibleName("Play")
  await toggle.click()
  await expect(toggle).toHaveAccessibleName("Pause")
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * 0.74, bounds.y + bounds.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(toggle).toHaveAccessibleName("Pause")
  await expect.poll(() => seconds(page)).toBeGreaterThan(97)
  await page.locator("#sound").click()
  await expect(page.locator("#level")).toHaveValue("0")
  await page.locator("#sound").click()
  await expect(page.locator("#level")).toHaveValue("0.85")
  const loop = page.locator("#loop")
  await loop.click()
  await expect(loop).toHaveAttribute("aria-pressed", "true")
  await seek(page, 132.54)
  await expect.poll(() => seconds(page)).toBeLessThan(2)
  await expect(toggle).toHaveAccessibleName("Pause")
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "1")
  await loop.click()
  await seek(page, 132.6)
  await expect(toggle).toHaveAccessibleName("Play again")
  await toggle.click()
  await expect(toggle).toHaveAccessibleName("Pause")
  expect(await seconds(page)).toBeLessThan(2)
  expect(audioRequests).toBe(1)
})

test("enabling repeat while the last audio is queued restarts a real voice", async ({ page }) => {
  await page.addInitScript(() => {
    // Simulate a device that still has 200ms to play after the source ends.
    AudioContext.prototype.getOutputTimestamp = function () {
      return { contextTime: Math.max(0, this.currentTime - 0.2), performanceTime: performance.now() }
    }
    const original = AudioBufferSourceNode.prototype.start
    let starts = 0
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      if (++starts === 1) {
        this.addEventListener("ended", () => document.getElementById("loop")?.click(), { once: true })
      } else if (this.loop) document.documentElement.dataset.looped = "true"
      return original.call(this, when, offset, duration)
    }
  })
  await open(page)
  await seek(page, 132.4)
  await page.locator("#toggle").click()
  await expect(page.locator("#loop")).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator("html")).toHaveAttribute("data-looped", "true")
  await expect.poll(() => seconds(page)).toBeLessThan(3)
  await expect(page.locator("#toggle")).toHaveAccessibleName("Pause")
})

test("encoded piano attack meets the first visible frame including on padded decoders", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when, offset = 0, duration) {
      if (this.buffer) {
        const samples = this.buffer.getChannelData(1)
        const attack = samples.findIndex((x) => Math.abs(x) > 0.01) / this.buffer.sampleRate
        document.documentElement.dataset.attack = String(attack - offset)
      }
      return original.call(this, when, offset, duration)
    }
  })
  await open(page)
  await page.locator("#toggle").click()
  await expect(page.locator("#toggle")).toHaveAccessibleName("Pause")
  const attack = await page.locator("html").getAttribute("data-attack")
  expect(attack).not.toBeNull()
  expect(Math.abs(Number(attack))).toBeLessThan(1 / 60)
})

test("network failure, retry and cancellation never cause unrequested playback", async ({ page }) => {
  await open(page)
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/*.mp3", async (route) => {
    await gate
    await route.continue()
  })
  await page.route("**/*.mp3", (route) => route.fulfill({ status: 503 }), { times: 1 })
  const toggle = page.locator("#toggle")
  await toggle.click()
  await expect(toggle).toHaveAccessibleName("Retry")
  await toggle.click()
  await expect(toggle).toHaveAccessibleName("Cancel loading")
  await toggle.click()
  release()
  await expect(toggle).toHaveAccessibleName("Play")
  await page.waitForTimeout(700)
  expect(await seconds(page)).toBe(0)
  await toggle.click()
  await expect(toggle).toHaveAccessibleName("Pause")
})

test("portrait and landscape layouts preserve the current passage and its score", async ({ page }) => {
  await open(page)
  await seek(page, 39.5)
  for (const [width, height, measures] of [
    [320, 568, 1],
    [390, 844, 1],
    [844, 390, 4],
    [768, 1024, 2],
    [1440, 900, 4],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator("#notation .measure")).toHaveCount(measures)
    await expect(page.locator("#notation .sounding")).toHaveCount(3)
    const rects = await page.evaluate(() =>
      ["#title", "#movement", "#piano", "#engraving", "#toggle", "#seek", "#show-score"].map(
        (selector) => {
          const r = document.querySelector(selector)?.getBoundingClientRect()
          return (
            r && [Math.floor(r.x), Math.floor(r.y), Math.ceil(r.right), Math.ceil(r.bottom), r.width]
          )
        },
      ),
    )
    for (const r of rects) {
      if (!r) throw new Error("No bounding box")
      expect(r[0]).toBeGreaterThanOrEqual(0)
      expect(r[1]).toBeGreaterThanOrEqual(0)
      expect(r[2]).toBeLessThanOrEqual(width)
      expect(r[3]).toBeLessThanOrEqual(height)
      expect(r[4]).toBeGreaterThan(0)
    }
    const [, , keyboard, , , , sheetToggle] = rects
    if (!keyboard || !sheetToggle) throw new Error("Missing instrument or score toggle")
    if (width < 610 && height > width) expect(sheetToggle[3]).toBeLessThan(keyboard[1])
    else expect(sheetToggle[1]).toBeGreaterThan(keyboard[3])
    await page.locator("#show-score").click()
    await expect(page.locator("#paper")).toBeHidden()
    await page.locator("#show-score").click()
    await expect(page.locator("#paper")).toBeVisible()
    expect(await seconds(page)).toBeCloseTo(39.5)
  }
})

test("a seek recreates the exact same canvas including particles and release tails", async ({
  page,
}) => {
  await open(page)
  const pixels = () =>
    page.evaluate(() =>
      Promise.all(
        ["piano", "roll"].map(async (id) => {
          const canvas = document.getElementById(id) as HTMLCanvasElement
          const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
          return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", pixels)))
        }),
      ),
    )
  for (const [width, height, time] of [
    [1440, 900, 1.08],
    [1280, 720, 124.88],
    [1280, 720, 86.5],
  ]) {
    await page.setViewportSize({ width, height })
    await expect
      .poll(() => page.locator("#roll").evaluate((el: HTMLCanvasElement) => el.width))
      .toBe(width)
    await seek(page, time)
    const image = await pixels()
    await seek(page, 124.88)
    await seek(page, 19.01)
    await seek(page, time)
    expect(await pixels(), `${width} × ${height} at ${time}s`).toEqual(image)
  }
})

test("falling bars reach their own key at the attack, including a black key", async ({ page }) => {
  await open(page)
  // Measured independently from the A0 end of the keyboard, in white-key widths.
  for (const [onset, center, staff] of [
    [0.25201, 25.5, 2],
    [0.491121, 27.5, 1],
    [18.955989, 27, 1],
  ]) {
    for (const ahead of [0.18, 0.065]) {
      await seek(page, onset - ahead)
      const [above, below] = await page.locator("#roll").evaluate(
        (roll: HTMLCanvasElement, { center, ahead }) => {
          const ctx = roll.getContext("2d") as CanvasRenderingContext2D
          const x = Math.floor((roll.width * center) / 52)
          const y = Math.floor(roll.height * (1 - ahead / 3.65))
          return [-5, 5].map((dy) => Array.from(ctx.getImageData(x, y + dy, 1, 1).data))
        },
        { center, ahead },
      )
      expect(above[3]).toBeGreaterThan(220)
      expect(below[3]).toBeLessThan(160)
      if (staff === 2) expect(above[2] - above[0]).toBeGreaterThan(50)
      else expect(above[0] - above[2]).toBeGreaterThan(50)
    }
  }
})

test.describe("touchscreen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test("a tap seeks once and tapping Play, Pause and the score toggle works", async ({ page }) => {
    await open(page)
    const slider = page.locator("#seek")
    const bounds = await slider.boundingBox()
    if (!bounds) throw Error("No seek bar")
    await slider.evaluate((input: HTMLInputElement) => {
      input.addEventListener(
        "pointerup",
        (event) => {
          input.dataset.tapX = String(event.clientX)
        },
        { once: true },
      )
    })
    await slider.tap({ position: { x: bounds.width / 2, y: bounds.height / 2 } })
    // Touch coordinates round to whole device pixels on some platforms.
    const tap = Number(await slider.getAttribute("data-tap-x")) - bounds.x
    expect(Math.abs(tap - bounds.width / 2)).toBeLessThanOrEqual(1.1)
    const span = Number(await slider.getAttribute("max"))
    expect(await seconds(page)).toBeCloseTo(((tap - 6.5) * span) / (bounds.width - 13), 4)
    await page.locator("#toggle").tap()
    await expect.poll(() => seconds(page)).toBeGreaterThan(67)
    await page.locator("#toggle").tap()
    await expect(page.locator("#toggle")).toHaveAccessibleName("Play")
    await page.locator("#show-score").tap()
    await expect(page.locator("#paper")).toBeHidden()
    await page.locator("#program").tap()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.locator("#dismiss").tap()
    await expect(page.getByRole("dialog")).toBeHidden()
  })
})
