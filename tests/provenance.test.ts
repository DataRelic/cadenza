import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { expect, it } from "vitest"
import prelude from "../pieces/bwv-846/piece.json"
import catalog from "../pieces/catalog.json"
import { pieceSchema } from "../src/model.ts"

const record = readFileSync("PROVENANCE.md", "utf8")

it.each(catalog)("records the score and artwork for %s", (slug) => {
  const dir = `pieces/${slug}/`
  const piece = pieceSchema.parse(JSON.parse(readFileSync(`${dir}piece.json`, "utf8")))
  for (const file of [piece.score, piece.art]) {
    const path = dir + file
    const digest = createHash("sha256").update(readFileSync(path)).digest("hex")
    expect(record).toContain(`](${path})`)
    expect(record).toContain(digest)
  }
})

it.each(["source", "licenseUrl"])("requires HTTPS for the %s link", (field) => {
  const credit = { ...prelude.credit, [field]: "http://example.org/score" }
  expect(pieceSchema.safeParse({ ...prelude, credit }).success).toBe(false)
})
