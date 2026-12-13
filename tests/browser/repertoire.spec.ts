import { expect, type Page, test } from "@playwright/test"
import type { CatalogueEntry, PerformanceData, ScorePage } from "../../src/model.ts"

const browse = (page: Page) => page.getByRole("button", { name: "Repertoire", exact: true })
const card = (page: Page, slug: string) => page.locator(`.work-card[data-piece="${slug}"]`)
const position = (page: Page) =>
  page.locator("#seek").evaluate((el: HTMLInputElement) => el.valueAsNumber)
async function seek(page: Page, at: number) {
  await page.locator("#seek").evaluate((el: HTMLInputElement, time: number) => {
    el.value = String(time)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  }, at)
}

test("the index loads only previews and a single choice plays the requested piece", async ({
  page,
  request,
}) => {
  const catalog: CatalogueEntry[] = await (await request.get("/catalog.json")).json()
  const requests: string[] = []
  page.on("request", (r) => requests.push(new URL(r.url()).pathname))
  await page.goto("/")
  const home = page.getByRole("main", { name: "Repertoire" })
  await expect(home).toBeVisible()
  await expect(page).toHaveTitle("Repertoire — Cadenza")
  await expect(page.locator("#viewer")).toBeHidden()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(home.locator('[aria-current="true"]')).toHaveCount(0)
  await expect(home.locator(".work-card")).toHaveCount(catalog.length)
  await page.evaluate(() =>
    Promise.all(
      Array.from(document.querySelectorAll<HTMLImageElement>("#works img"), (img) => img.decode()),
    ),
  )
  const files = () => requests.filter((path) => /\.(webp|json|mp3)$/.test(path)).sort()
  const previews = ["/catalog.json", ...catalog.map((e) => e.preview)]
  expect(files()).toEqual(previews.toSorted())
  await home.getByRole("button", { name: "Piano", exact: true }).click()
  const prelude = catalog.find((e) => e.slug === "bwv-846")
  if (!prelude) throw new Error("Missing Prelude")
  const choice = card(page, prelude.slug)
  await choice.press("Enter")
  await expect(page).toHaveURL("/?piece=bwv-846")
  await expect(page.locator("#toggle")).toHaveAccessibleName("Pause")
  await expect(page.locator("#toggle")).toBeFocused()
  expect(files()).toEqual(
    [...previews, prelude.artwork, prelude.layouts[4], prelude.events, prelude.audio].sort(),
  )
  await page.locator("#browse").click()
  await expect(page.locator("#library .work-card:visible")).toHaveCount(catalog.length)
  await expect(choice).toHaveAccessibleName(/Return to/)
  await page.goBack()
  await expect(page).toHaveURL("/")
  await expect(home).toBeVisible()
  await expect(home.getByRole("button", { name: "Piano", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await expect(choice).toBeFocused()
  await expect(choice).toHaveAccessibleName(/Play/)
  await page.goForward()
  await expect(page.locator("#viewer")).toBeVisible()
  await expect(page.locator("#toggle")).toHaveAccessibleName("Play")
  expect(await position(page)).toBe(0)
  await page.getByRole("link", { name: "Cadenza home" }).click()
  await expect(page).toHaveURL("/")
  await expect(home).toBeVisible()
  expect(requests.filter((path) => path.endsWith(".mp3"))).toEqual([prelude.audio])
})

test("filters group the scores and expand a single result without loading any music", async ({
  page,
  request,
}) => {
  const catalog: CatalogueEntry[] = await (await request.get("/catalog.json")).json()
  const music: string[] = []
  page.on("request", (r) => {
    if (/(-events-|-score\d-).*json$|\.mp3$/.test(r.url())) music.push(r.url())
  })
  await page.goto("/")
  const home = page.locator("#home")
  for (const category of ["Piano", "Ensemble", "Orchestra", "All works"]) {
    const filter = home.getByRole("button", { name: category, exact: true })
    await filter.click()
    await expect(filter).toHaveAttribute("aria-pressed", "true")
    const choices = catalog.filter(
      (e) => category === "All works" || (e.piece.presentation ?? "piano") === category.toLowerCase(),
    )
    await expect(home.locator(".work-card:visible")).toHaveCount(choices.length)
    for (const { slug } of choices) await expect(card(page, slug)).toBeVisible()
    await expect(home.locator("#listening-note")).toBeVisible({ visible: choices.length === 1 })
    if (choices.length === 1) {
      const work = choices[0]
      await expect(home.locator("#note-text")).toHaveText(work.piece.description)
      await expect(card(page, work.slug).locator("img")).toHaveAttribute("src", work.artwork)
    }
  }
  expect(music).toEqual([])
})

test("the preview remains visible while its panorama loads", async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const scene = "**/mountain-king-scene-*.webp"
  await page.route(scene, async (route) => {
    await gate
    await route.continue()
  })
  await page.goto("/")
  const image = card(page, "mountain-king").locator("img")
  await image.evaluate((img: HTMLImageElement) => img.decode())
  const pending = page.waitForRequest(scene)
  await page.getByRole("button", { name: "Orchestra", exact: true }).click()
  try {
    await pending
    await expect(image).toHaveAttribute("src", /-preview-/)
    await expect(image).toBeVisible()
  } finally {
    release()
  }
  await expect(image).toHaveAttribute("src", /-scene-/)
  expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(960)
})

test("a phone returns to the chosen painting after playing from the bottom of the index", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/")
  const home = page.locator("#home")
  const choice = card(page, "clair-de-lune")
  await choice.scrollIntoViewIfNeeded()
  const top = await home.evaluate((node) => node.scrollTop)
  expect(top).toBeGreaterThan(0)
  await choice.click()
  await expect(page.locator("#toggle")).toHaveAccessibleName("Pause")
  await expect(page).toHaveURL("/?piece=clair-de-lune")
  await page.goBack()
  await expect(choice).toBeInViewport({ ratio: 0.95 })
  expect(await home.evaluate((node) => node.scrollTop)).toBeCloseTo(top, 0)
})

test("cancelling a slow history navigation leaves the gallery at its own address", async ({ page }) => {
  await page.goto("/?piece=bwv-846")
  await page.getByRole("link", { name: "Cadenza home" }).click()
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route("**/bwv-846-events-*.json", async (route) => {
    await gate
    await route.continue().catch(() => {})
  })
  await page.goBack()
  const prelude = card(page, "bwv-846")
  try {
    await expect(prelude).toHaveAccessibleName(/Cancel loading/)
    await prelude.click()
    await expect(page).toHaveURL("/")
    await expect(prelude).toHaveAttribute("aria-busy", "false")
  } finally {
    release()
  }
  await card(page, "canon-in-d").click()
  await expect(page.locator("#toggle")).toHaveAccessibleName("Pause")
  await expect(page).toHaveURL("/?piece=canon-in-d")
  await page.goBack()
  await expect(page.locator("#home")).toBeVisible()
  await expect(page.locator("#toggle")).toHaveAttribute("data-status", "ready")
})

test("unknown and failed links offer a choice, and a failed first choice can be retried", async ({
  page,
}) => {
  await page.goto("/?piece=missing")
  await expect(page).toHaveURL("/")
  await expect(page.locator(".library-message")).toContainText("isn’t available")
  await page.route("**/mountain-king-events-*.json", (route) => route.fulfill({ status: 503 }), {
    times: 2,
  })
  await page.goto("/?piece=mountain-king")
  await expect(page).toHaveURL("/")
  const choice = card(page, "mountain-king")
  await expect(choice).toBeVisible()
  await choice.click()
  await expect(page.locator(".library-message")).toContainText("Select it to try again")
  await expect(choice).toHaveAttribute("aria-busy", "false")
  await choice.click()
  await expect(page).toHaveURL("/?piece=mountain-king")
  await expect(page.locator("#toggle")).toHaveAccessibleName("Pause")
})

test("browse without starting sound, switch in place and keep the listener’s settings", async ({
  page,
  request,
}) => {
  const catalog: CatalogueEntry[] = await (await request.get("/catalog.json")).json()
  // Each switch decodes a complete recording and plays through a loop boundary.
  test.setTimeout(15000 + catalog.length * 8000)
  const assets: string[] = []
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("request", (r) => assets.push(new URL(r.url()).pathname))
  await page.goto(`/?piece=${catalog[0].slug}`)
  const toggle = page.locator("#toggle")
  const viewer = page.locator("#viewer")
  await expect(viewer).toHaveAttribute("data-piece", catalog[0].slug)
  expect(assets.filter((path) => path.endsWith(".webp"))).toEqual([catalog[0].artwork])
  await page.locator("#loop").click()
  await page.locator("#sound").click()
  await page.locator("#show-score").click()
  await browse(page).click()
  await expect(page.locator(".work-card")).toHaveCount(catalog.length)
  await expect(card(page, catalog[0].slug)).toHaveAttribute("aria-current", "true")
  expect(assets.filter((path) => path.endsWith(".mp3"))).toEqual([])
  for (const entry of catalog.slice(1)) expect(assets).not.toContain(entry.events)
  for (const entry of [...catalog.slice(1), catalog[0]]) {
    await card(page, entry.slug).click()
    await expect(viewer).toHaveAttribute("data-piece", entry.slug)
    await expect(page.locator("#title")).toHaveText(entry.piece.title)
    await expect(page.locator("#scene")).toHaveAttribute("src", entry.artwork)
    await expect(page.locator("#library")).toBeHidden()
    await expect(toggle).toHaveAccessibleName("Pause")
    await expect.poll(() => position(page)).toBeGreaterThan(0.1)
    await expect(page.locator("#paper")).toBeHidden()
    await expect(page.locator("#loop")).toHaveAttribute("aria-pressed", "true")
    await expect(page.locator("#level")).toHaveValue("0")
    await expect(page.locator("#legend li")).toHaveCount(
      entry.piece.seating?.flat().length ?? entry.piece.parts.flatMap((p) => p.staves).length,
    )
    await expect(page.locator("#piano")).toBeVisible({
      visible: (entry.piece.presentation ?? "piano") === "piano",
    })
    await expect(page.locator("#edition a")).toHaveCount(2)
    await expect(page.locator("#passages button")).toHaveCount(entry.piece.analysis.length)
    await expect(page.locator("#marks i")).toHaveCount(entry.piece.analysis.length - 1)
    await expect(page.locator("#seek")).toHaveAttribute("max", String(entry.durationSec))
    await seek(page, entry.durationSec - 0.15)
    await expect.poll(() => position(page)).toBeLessThan(2)
    await expect(toggle).toHaveAccessibleName("Pause")
    await browse(page).click()
    await expect(card(page, entry.slug)).toHaveAccessibleName(/Return to/)
  }
  expect(assets.filter((path) => path.endsWith(".mp3"))).toEqual(
    [...catalog.slice(1), catalog[0]].map((e) => e.audio),
  )
  expect(assets.filter((path) => path === "/")).toHaveLength(1)
  await page.keyboard.press("Escape")
  await expect(browse(page)).toBeFocused()
  await page.goBack()
  await expect(viewer).toHaveAttribute("data-piece", catalog.at(-1)?.slug ?? "")
  await expect(toggle).toHaveAccessibleName("Play")
  await page.locator("#show-score").click()
  const last = catalog[catalog.length - 1]
  const systems: ScorePage[] = await (await request.get(last.layouts[4])).json()
  await expect(page.locator("#notation .measure")).toHaveCount(systems[0].to)
  await page.goForward()
  await expect(viewer).toHaveAttribute("data-piece", catalog[0].slug)
  expect(await position(page)).toBe(0)
  expect(errors).toEqual([])
})

test("opening a performance by URL is silent and the timed score follows each new work", async ({
  page,
  request,
}) => {
  const catalog: CatalogueEntry[] = await (await request.get("/catalog.json")).json()
  const audio: string[] = []
  page.on("request", (r) => {
    if (r.url().endsWith(".mp3")) audio.push(r.url())
  })
  for (const entry of catalog) {
    const data: PerformanceData = await (await request.get(entry.events)).json()
    await page.goto(`/?piece=${entry.slug}`)
    await expect(page.locator("#viewer")).toHaveAttribute("data-piece", entry.slug)
    await expect(page.locator("#toggle")).toHaveAccessibleName("Play")
    await page.locator("#program").click()
    await expect(page.locator("#notes-name")).toHaveText(entry.piece.title)
    await expect(page.locator("#edition a").first()).toHaveAttribute("href", entry.piece.credit.source)
    await page.locator("#passages button").last().click()
    await expect(page.locator("#movement")).toHaveText(entry.piece.analysis.at(-1)?.name ?? "")
    const indices = [0, Math.floor(data.notes.length / 2), data.notes.length - 1]
    for (const [width, height, count] of [
      [1440, 900, 4],
      [768, 1024, 2],
      [390, 844, 1],
    ]) {
      const pages: ScorePage[] = await (await request.get(entry.layouts[count])).json()
      await page.setViewportSize({ width, height })
      await seek(page, 0)
      await expect(page.locator("#notation .measure")).toHaveCount(pages[0].to)
      for (const i of indices) {
        const note = data.notes[i]
        const t = note.startSec + 0.0001
        await seek(page, t)
        const system = pages.find((p) => p.from <= note.measure && note.measure <= p.to)
        if (!system) throw new Error(`No system for measure ${note.measure}`)
        const heads = new Set(
          data.notes
            .filter((n) => !system.labels || system.labels.some((l) => l.part === n.part))
            .flatMap((n) => n.glyphs.filter((g) => g.startSec <= t && t < g.endSec).map((g) => g.id)),
        )
        const shown = await page
          .locator("#notation .sounding")
          .evaluateAll((els) => els.map((el) => el.id))
        expect(shown.sort()).toEqual([...heads].sort())
        await expect(page.locator("#engraving")).toHaveAttribute("data-from", String(system.from))
      }
    }
    await seek(page, data.durationSec)
    await expect(page.locator(".sounding")).toHaveCount(0)
    await expect(page.locator("#toggle")).toHaveAccessibleName("Play again")
  }
  expect(audio).toEqual([])
})

test("a failed or cancelled selection keeps the previous performance intact", async ({ page }) => {
  await page.goto("/?piece=bwv-846")
  await expect(page.locator("#viewer")).toBeVisible()
  await seek(page, 20)
  await browse(page).click()
  const target = card(page, "clair-de-lune")
  await page.route("**/clair-de-lune-events-*.json", (route) => route.fulfill({ status: 503 }), {
    times: 1,
  })
  await target.click()
  await expect(page.locator(".library-message")).toBeVisible()
  await expect(page.locator("#title")).toHaveText("Prelude in C Major")
  let release = () => {}
  const barrier = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    "**/clair-de-lune-events-*.json",
    async (route) => {
      await barrier
      await route.continue().catch(() => {})
    },
    { times: 1 },
  )
  await target.click()
  await expect(target).toHaveAttribute("aria-busy", "true")
  await page.keyboard.press("Escape")
  release()
  await expect(page.locator("#viewer")).toHaveAttribute("data-piece", "bwv-846")
  expect(await position(page)).toBe(20)
  await browse(page).click()
  await target.click()
  await expect(page.locator("#title")).toHaveText("Clair de lune")
  await expect(page.locator("#toggle")).toHaveAccessibleName("Pause")
})
