import { AxeBuilder } from "@axe-core/playwright"
import { expect, test } from "@playwright/test"

test("the Prelude on a laptop and a passage on a phone", async ({ page }) => {
  await page.goto("/?piece=bwv-846")
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "1")
  await expect(page.locator("#part-labels use")).toHaveAttribute("href", "#instrument-grand-piano")
  await expect(page.locator("#notation")).toHaveAccessibleName("Measures 1 to 4 · Grand piano")
  await page.evaluate(() => document.fonts.ready)
  await expect(page).toHaveScreenshot("opening.png")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator("#seek").evaluate((input: HTMLInputElement) => {
    input.value = "39.5"
    input.dispatchEvent(new Event("input"))
  })
  await expect(page.locator("#notation .measure")).toHaveCount(1)
  await expect(page).toHaveScreenshot("phone.png")
})

test("the repertoire home on a laptop and a phone", async ({ page }) => {
  await page.goto("/")
  await expect(page.locator("#home")).toBeVisible()
  await page.evaluate(() =>
    Promise.all([
      document.fonts.ready,
      ...Array.from(document.querySelectorAll<HTMLImageElement>("#works img"), (image) =>
        image.decode(),
      ),
    ]),
  )
  await expect(page).toHaveScreenshot("home.png")
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page).toHaveScreenshot("home-phone.png")
})

test("the in-player repertoire on a laptop and a phone", async ({ page }) => {
  await page.goto("/?piece=bwv-846")
  await page.locator("#browse").click()
  await page.mouse.move(0, 0)
  await page.evaluate(() =>
    Promise.all([document.fonts.ready, ...Array.from(document.images, (image) => image.decode())]),
  )
  await expect(page).toHaveScreenshot("repertoire.png")
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page).toHaveScreenshot("repertoire-phone.png")
})

test("player, repertoire, program notes and credits pass automated accessibility checks", async ({
  page,
}) => {
  await page.goto("/")
  await expect(page.locator("#home")).toBeVisible()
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
  await page.goto("/?piece=bwv-846")
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "1")
  await check()
  await page.locator("#program").click()
  await page.locator("summary").click()
  await check()
  await page.keyboard.press("Escape")
  await expect(page.locator("#program")).toBeFocused()
  await page.locator("#browse").click()
  await page.locator("#library").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await check()
  await page.keyboard.press("Escape")
  await expect(page.locator("#browse")).toBeFocused()
  await page.setViewportSize({ width: 375, height: 667 })
  await expect(page.locator("#notation .measure")).toHaveCount(1)
  await check()
})

test("fullscreen keeps the playhead and exits with the same control", async ({ page }) => {
  await page.goto("/?piece=bwv-846")
  await expect(page.locator("#engraving")).toHaveAttribute("data-from", "1")
  await page.locator("#forward").click()
  const position = await page.locator("#seek").inputValue()
  await page.getByRole("button", { name: "Enter fullscreen" }).click()
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)
  await page.getByRole("button", { name: "Exit fullscreen" }).click()
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false)
  expect(await page.locator("#seek").inputValue()).toBe(position)
})
