import { AxeBuilder } from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"
import type { CatalogueEntry, PerformanceData, ScorePage } from "../../src/model.ts"

const slug = "mountain-king"

async function open(page: Page) {
  await page.goto(`/?piece=${slug}`)
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "1")
  await page.evaluate(() => document.fonts.ready)
}

async function seek(page: Page, t: number) {
  await page.locator("#seek").evaluate((el: HTMLInputElement, t) => {
    el.value = String(t)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  }, t)
}

async function light(page: Page) {
  // Read the light over the left eye, not the underlying WebP.
  return page.locator("#roll").evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d")
    const box = document.getElementById("scene")?.getBoundingClientRect()
    if (!box || !ctx) throw new Error("Missing scene")
    const stage = canvas.getBoundingClientRect()
    const x = ((box.left - stage.left + 0.47 * box.width) * canvas.width) / stage.width
    const y = ((box.top - stage.top + 0.237 * box.height) * canvas.height) / stage.height
    return ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data[3]
  })
}

test("all eighteen desks, the stage lighting and the visible score are driven by one clock", async ({
  page,
  request,
}) => {
  const catalog: CatalogueEntry[] = await (await request.get("/catalog.json")).json()
  const entry = catalog.find((c) => c.slug === slug)
  if (!entry) throw new Error("No Mountain King")
  const data: PerformanceData = await (await request.get(entry.events)).json()
  const desks = entry.piece.seating?.flat() ?? []
  const errors: string[] = []
  page.on("pageerror", (err) => errors.push(err.message))
  await open(page)
  await expect(page.locator("#piano")).toBeHidden()
  await expect(page.locator("#legend use")).toHaveCount(18)
  await expect(page.locator("#legend [data-playing]")).toHaveText(["Horns"])
  await expect(page.locator("#notation .sounding")).toHaveCount(2)
  const quiet = await light(page)
  const seen = new Set<string>()
  const systems: ScorePage[] = await (await request.get(entry.layouts[4])).json()
  for (const p of systems) {
    const t = data.measures[p.from - 1].startSec + 0.078
    await seek(page, t)
    const active = data.notes.filter((n) => t >= n.startSec && t < n.startSec + n.durSec)
    const on = desks
      .filter((d) => d.parts.some((id) => active.some((n) => n.part === id)))
      .map((d) => d.name)
    const playing = page.locator("#legend [data-playing]")
    expect(await playing.allTextContents()).toEqual(on)
    for (const n of active) seen.add(n.part)
    const visible = active.filter((n) => p.labels?.some((l) => l.part === n.part))
    const heads = await page.locator("#notation .sounding").evaluateAll((els) => els.map((el) => el.id))
    expect(heads.sort()).toEqual(visible.map((n) => n.id).sort())
    await expect(page.locator("#part-labels use")).toHaveCount(4)
    expect(
      await page
        .locator("#part-labels span")
        .evaluateAll((labels) =>
          labels.every(
            (l) =>
              l.getBoundingClientRect().right <= (l.parentElement?.getBoundingClientRect().right ?? 0),
          ),
        ),
    ).toBe(true)
  }
  for (const part of entry.piece.parts) {
    if (seen.has(part.id)) continue
    const n = data.notes.find((n) => n.part === part.id)
    if (!n) throw new Error(part.id)
    await seek(page, n.startSec + 0.001)
    await expect(page.locator(`#legend li[data-parts~="${part.id}"]`)).toHaveAttribute(
      "data-playing",
      "",
    )
  }
  await seek(page, 115.76)
  expect(await light(page)).toBeGreaterThan(quiet + 80)
  await expect(page).toHaveScreenshot("tutti.png")
  const pixels = () => page.locator("#roll").evaluate((c: HTMLCanvasElement) => c.toDataURL())
  const original = await pixels()
  await seek(page, 153.4)
  await expect(page.locator("#legend [data-playing]")).toHaveText(["Timpani"])
  await expect(page.locator("#notation .sounding")).toHaveAttribute("id", "ntimpani-87-1-1")
  const early = await light(page)
  await seek(page, 154.6)
  expect(await light(page)).toBeGreaterThan(early)
  await seek(page, 115.76)
  expect((await pixels()) === original).toBe(true)
  await seek(page, data.durationSec)
  await expect(page.locator("#legend [data-playing]")).toHaveCount(0)
  expect(await light(page)).toBe(0)
  expect(errors).toEqual([])
})

test("compact score, landscape and hidden paper keep players labelled and captions separate", async ({
  page,
}) => {
  await open(page)
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [844, 390],
    [820, 1180],
    [320, 568],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await seek(page, 110.37)
    await expect(page.locator("#part-labels use")).toHaveCount(width < 970 ? 2 : 4)
    await expect
      .poll(() =>
        page.evaluate(() => {
          const text = document.querySelector(".work")?.getBoundingClientRect()
          const labels = Array.from(document.querySelectorAll("#legend li span"), (e) =>
            e.getBoundingClientRect(),
          )
          const stage = document.querySelector("#stage")?.getBoundingClientRect()
          if (!stage || !text) return false
          const symbols = Array.from(document.querySelectorAll("#legend li svg"), (e) =>
            e.getBoundingClientRect(),
          )
          return labels.every(
            (box, i) =>
              box.left >= 0 &&
              box.right <= innerWidth &&
              box.bottom <= stage.bottom &&
              symbols[i].top - symbols[i].height * 0.38 > text.bottom &&
              labels.every(
                (b, j) =>
                  j === i ||
                  box.right < b.left ||
                  box.left > b.right ||
                  box.bottom < b.top ||
                  box.top > b.bottom,
              ),
          )
        }),
      )
      .toBe(true)
  }
  await expect(page).toHaveScreenshot("seating-phone.png")
  await page.locator("#show-score").click()
  await expect(page.locator("#paper")).toBeHidden()
  await seek(page, 153.1)
  await expect(page.locator("#legend [data-playing]")).toHaveText(["Timpani"])
  await page.locator("#show-score").click()
  await expect(page.locator("#part-labels span")).toHaveText(["Piccolo", "Timpani"])
  await expect(page.locator("#notation .sounding")).toHaveCount(1)
})

test("reduced motion keeps cues and removes flying notes and sparks", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page)
  await seek(page, 2.1)
  const reduced = await page.locator("#roll").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await seek(page, 2.1)
  const full = await page.locator("#roll").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  expect(full === reduced).toBe(false)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seek(page, 115.76)
  await expect(page.locator("#legend [data-playing]").first()).toBeVisible()
  expect(await light(page)).toBeGreaterThan(0)
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
})
