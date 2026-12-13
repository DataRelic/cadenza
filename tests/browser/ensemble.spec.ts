import { AxeBuilder } from "@axe-core/playwright"
import { expect, type Page, test } from "@playwright/test"

const slug = "eine-kleine-nachtmusik"
const all = ["Violin I", "Violin II", "Viola", "Cello"]

async function open(page: Page, work = slug) {
  await page.goto(`/?piece=${work}`)
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "1")
  await page.evaluate(() => document.fonts.ready)
}

async function seek(page: Page, time: number) {
  await page.locator("#seek").evaluate((el: HTMLInputElement, t) => {
    el.value = String(t)
    el.dispatchEvent(new Event("input", { bubbles: true }))
  }, time)
}

// Read the actual canvas. Look for an opaque white star at the time
// column in each row, independently of the classes painted into the SVG.
async function litRows(page: Page) {
  return page.locator("#roll").evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Missing stage")
    const box = canvas.getBoundingClientRect()
    const scale = canvas.height / box.height
    const x = Math.floor(canvas.width * 0.336)
    return Array.from(document.querySelectorAll("#legend li"), (el) => {
      const row = el.getBoundingClientRect()
      const y = Math.round((row.top + row.height * 0.2 - box.top) * scale)
      const pixels = ctx.getImageData(x - 1, y, 3, Math.floor(row.height * 0.6 * scale)).data
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 225 && pixels[i + 1] > 225 && pixels[i + 2] > 225 && pixels[i + 3] > 230)
          return el.textContent
      }
      return ""
    }).filter(Boolean)
  })
}

test("the lake and the four named staves share the same attacks and rests", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (err) => errors.push(err.message))
  await page.setViewportSize({ width: 1586, height: 992 })
  await open(page)
  await expect(page.locator("#piano")).toBeHidden()
  await expect(page.locator("#legend li")).toHaveText(all)
  await expect(page.locator("#part-labels span")).toHaveText(all)
  await expect(page.locator("#part-labels span").nth(2).locator("use")).toHaveAttribute(
    "href",
    "#instrument-viola",
  )
  await expect(page.locator("#notation .sounding")).toHaveCount(8)
  expect(await litRows(page)).toEqual(all)
  await seek(page, 8)
  await expect(page.locator("#movement")).toHaveText("First theme")
  await expect(page.locator("#range")).toHaveText("Measures 5–8")
  await expect(page.locator("#notation .sounding")).toHaveCount(5)
  await expect(page).toHaveScreenshot("serenade.png")
  const canvas = page.locator("#roll")
  const first = await canvas.screenshot()
  await seek(page, 18.55)
  expect(await litRows(page)).toEqual(all.slice(0, 2))
  await expect(page.locator("#notation .sounding")).toHaveCount(2)
  await page.locator("#show-score").click()
  await expect(page.locator("#paper")).toBeHidden()
  await expect.poll(() => litRows(page)).toEqual(all.slice(0, 2))
  await seek(page, 20.5)
  expect(await litRows(page)).toEqual(all)
  await page.locator("#show-score").click()
  await seek(page, 8)
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "5")
  expect((await canvas.screenshot()).equals(first)).toBe(true)
  expect(errors).toEqual([])
})

test("the Canon adds one violin at each entrance and reflows the fast passages", async ({ page }) => {
  await open(page, "canon-in-d")
  const players = ["Violin I", "Violin II", "Violin III", "Cello"]
  const labels = page.locator("#part-labels span")
  await expect(labels).toHaveText(players)
  await expect(page.locator("#legend li")).toHaveText(players)
  await expect(page.locator('#part-labels use[href="#instrument-violin"]')).toHaveCount(3)
  await expect(labels.last().locator("use")).toHaveAttribute("href", "#instrument-cello")
  for (const [i, t] of [0, 8.03, 15.92, 23.7].entries()) {
    await seek(page, t)
    await expect(page.locator("#notation .sounding")).toHaveCount(i + 1)
    expect(await litRows(page)).toEqual([...players.slice(0, i), "Cello"])
  }
  await seek(page, 79)
  await expect(page.locator("#notation")).toHaveAccessibleName(/^Measures 21 to 22 · /)
  await expect(page).toHaveScreenshot("canon.png")
  await seek(page, 214)
  await expect(page.locator("#notation")).toHaveAccessibleName(/^Measures 55 to 57 · /)
  await expect(page.locator("#notation .sounding")).toHaveCount(4)
  await page.setViewportSize({ width: 390, height: 844 })
  await seek(page, 26.57)
  await expect(labels).toHaveText(["Violin I", "Violin III"])
  await expect(page).toHaveScreenshot("canon-phone.png")
  await page.locator("#program").click()
  await page.locator("summary").click()
  await expect(page.locator("#edition")).toContainText("Michael Fischer v. Mollard")
  await expect(page.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by/4.0/",
  )
  await page.locator("#passages button").first().click()
  await expect(labels).toHaveText(["Violin I", "Cello"])
  await expect(page.locator("#notation .sounding")).toHaveCount(1)
})

test("the oboe answers the violin, the flute lifts the tune, then both winds rest", async ({ page }) => {
  const players = ["Flute", "Oboe", "Violin", "Cello"]
  const labels = page.locator("#part-labels span")
  await open(page, "brandenburg-2-andante")
  await expect(page.locator("#legend li")).toHaveText(players)
  await expect(page.locator('#legend li[data-family="woodwind"]')).toHaveText(players.slice(0, 2))
  await expect(labels).toHaveText(players)
  for (const [i, name] of players.entries()) {
    await expect(labels.nth(i).locator("use")).toHaveAttribute(
      "href",
      `#instrument-${name.toLowerCase()}`,
    )
  }
  for (const [i, t] of [0, 1.98, 7.63, 13.43].entries()) {
    await seek(page, t)
    expect(await litRows(page)).toEqual(players.slice(3 - i))
    await expect(page.locator(".sounding")).toHaveCount(i + 1)
  }
  await seek(page, 14.18)
  await expect(page.locator("#movement")).toHaveText("An octave higher")
  await expect(page.locator("#nflute-6-1-1.sounding")).toHaveCount(1)
  await expect(page).toHaveScreenshot("andante.png")
  const canvas = page.locator("#roll")
  const first = await canvas.screenshot()
  await seek(page, 15.4)
  expect(await litRows(page)).toEqual(["Flute", "Cello"])
  await seek(page, 65.8)
  expect(await litRows(page)).toEqual(["Violin", "Cello"])
  await expect(page.locator("#movement")).toHaveText("Two strings")
  await seek(page, 183.17)
  expect(await litRows(page)).toEqual(players)
  await expect(page.locator("#nviolin-65-1-1.sounding .accid use")).toHaveCount(1)
  await seek(page, 14.18)
  expect((await canvas.screenshot()).equals(first)).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(labels).toHaveText(["Flute", "Oboe"])
  await expect(page).toHaveScreenshot("andante-phone.png")
  await seek(page, 7.63)
  await expect(labels).toHaveText(["Oboe", "Violin"])
  await expect(page.locator("#notation .sounding")).toHaveCount(2)
  await page.locator("#program").click()
  await page.locator("summary").click()
  await expect(page.locator("#edition")).toContainText("concert flute plays the recorder part")
  await expect(page.locator("#ensemble-credit")).toContainText("VSCO 2 Community Edition")
  await page.locator("#passages button").first().click()
  await expect(labels).toHaveText(["Violin", "Cello"])
})

test("small scores change pair on cue and keep printed numbers across both repeats", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  const names = page.locator("#part-labels span")
  await expect(names).toHaveText(["Violin I", "Cello"])
  await seek(page, 14.4)
  await expect(page.locator("#movement")).toHaveText("Quick turns")
  await expect(names).toHaveText(["Violin I", "Viola"])
  await seek(page, 18.55)
  await expect(names).toHaveText(["Violin I", "Violin II"])
  await expect(page.locator("#legend li")).toHaveText(all)
  await expect(page).toHaveScreenshot("duet.png")
  await seek(page, 99.1)
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "56")
  await expect(page.locator("#notation")).toHaveAccessibleName("Measure 1 · Violin I, Cello")
  await expect(page.locator("#range")).toHaveText("Measures 1–4")
  await seek(page, 345.35)
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "193")
  await expect(page.locator("#notation")).toHaveAccessibleName(/^Measure 56 · /)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(names).toHaveText(all)
  await expect(page.locator("#notation")).toHaveAccessibleName(/^Measures 56 to 59 · /)
  await page.locator("#program").click()
  await expect(page.locator("#passages h4")).toHaveCount(6)
  await expect(page.locator("#passages button[aria-current]")).toBeInViewport()
  await page.locator("summary").click()
  await expect(page.getByRole("link", { name: /VSCO 2/ })).toBeVisible()
  await expect(page.locator("#piano-credit")).toBeHidden()
  await page.locator("#passages button").last().click()
  await expect(page.locator("#range")).toHaveText("Measures 131–137")
  await page.getByRole("button", { name: "Return to beginning" }).click()
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "1")
})

test("the ensemble player and its credits remain accessible in reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page)
  const check = async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze()
    expect(
      violations.map(({ id, nodes }) => [
        id,
        nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      ]),
    ).toEqual([])
  }
  await check()
  await page.locator("#program").click()
  await page.locator("summary").click()
  await check()
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 375, height: 667 })
  await expect(page.locator("#notation .measure")).toHaveCount(1)
  await check()
  await open(page, "brandenburg-2-andante")
  await seek(page, 14.18)
  await expect(page.locator("#part-labels span")).toHaveText(["Flute", "Oboe"])
  await check()
  await page.locator("#program").click()
  await page.locator("summary").click()
  await check()
})
