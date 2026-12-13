import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { extname } from "node:path"
import { z } from "zod"
import { type CatalogueEntry, pieceSchema } from "../src/model.ts"
import { ingest } from "./engrave.ts"

const output = ".generated/public"
const catalog: CatalogueEntry[] = []
const pieces = z
  .array(z.string().regex(/^[a-z0-9-]+$/))
  .nonempty()
  .parse(JSON.parse(readFileSync("pieces/catalog.json", "utf8")))
const scoreOnly = process.argv.includes("--score-only")
if (new Set(pieces).size !== pieces.length) throw new Error("Repeated piece in catalog")
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex").slice(0, 8)

if (!scoreOnly) rmSync(output, { recursive: true, force: true })
mkdirSync(`${output}/assets`, { recursive: true })
for (const slug of pieces) {
  const dir = `pieces/${slug}/`
  const piece = pieceSchema.parse(JSON.parse(readFileSync(`${dir}piece.json`, "utf8")))
  const { data, pages } = await ingest(readFileSync(dir + piece.score, "utf8"), piece)
  const json = JSON.stringify(data)
  const eventsFile = `.generated/${slug}.json`
  writeFileSync(eventsFile, json)
  console.log(
    `${slug} · ${data.measures.length} measures · ${data.notes.length} attacks · ${data.durationSec.toFixed(2)} seconds`,
  )
  if (scoreOnly) continue
  const asset = (key: string, contents: Buffer | string, extension: string) => {
    const url = `/assets/${slug}-${key}-${hash(contents)}${extension}`
    writeFileSync(output + url, contents)
    return url
  }
  const events = asset("events", json, ".json")
  const layouts = Object.fromEntries(
    Object.entries(pages).map(([count, value]) => [
      count,
      asset(`score${count}`, JSON.stringify(value), ".json"),
    ]),
  )
  const artwork = asset("scene", readFileSync(dir + piece.art), extname(piece.art))
  // The gallery can show the whole collection before fetching a stage painting.
  const preview = asset(
    "preview",
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      dir + piece.art,
      "-frames:v",
      "1",
      "-vf",
      "scale='min(iw,960)':-2:flags=lanczos",
      "-c:v",
      "libwebp",
      "-quality",
      "86",
      "-compression_level",
      "6",
      "-f",
      // Emit the encoded frame intact. The WebP muxer seeks to finalize its header.
      "image2pipe",
      "pipe:1",
    ]),
    ".webp",
  )
  const { credit } = piece
  const tags = JSON.stringify({
    title: `${piece.title} · ${piece.catalogue}`,
    composer: piece.composer,
    album: piece.collection,
    copyright:
      "Cadenza performance © 2026 DataRelic · https://cadenza.datarelic.dev/ · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · Third-party credits in comment and description",
    // Keep an adapted edition's attribution with the audio outside the player.
    description: credit.changes
      ? `${credit.edition} · ${credit.source} · ${credit.license} · ${credit.licenseUrl} · ${credit.changes}`
      : undefined,
  })
  const renderer = piece.presentation ?? "piano"
  const orchestral = renderer !== "piano"
  const parameters = JSON.stringify(
    orchestral ? { ...piece.performance.ensemble, parts: piece.parts } : (piece.performance.piano ?? {}),
  )
  const sources =
    renderer === "orchestra"
      ? ["orchestra_sources.py", "orchestra_sources.json", "vsco_sources.py", "vsco_sources.json"]
      : orchestral
        ? ["strings.py", "woodwinds.py", "sampler.py", "vsco_sources.py", "vsco_sources.json"]
        : ["piano_sources.py", "piano_sources.json"]
  const recipe = hash(
    json +
      tags +
      parameters +
      [`${renderer}.py`, ...sources, "sample_cache.py", "mix.py"]
        .map((file) => readFileSync(`tools/${file}`, "utf8"))
        .join(""),
  )
  const audioFile = `.generated/${slug}-${recipe}.mp3`
  if (!existsSync(audioFile))
    execFileSync(
      "uv",
      ["run", "--script", `tools/${renderer}.py`, eventsFile, audioFile, tags, parameters],
      {
        stdio: "inherit",
      },
    )
  // Keep the address of an unchanged performance across repertoire updates.
  const audio = asset(
    piece.parts.every((p) => p.family === "strings") ? "strings" : renderer,
    readFileSync(audioFile),
    ".mp3",
  )
  catalog.push({ slug, durationSec: data.durationSec, piece, events, layouts, audio, artwork, preview })
}
if (!scoreOnly) {
  writeFileSync(`${output}/catalog.json`, JSON.stringify(catalog))
  for (const file of ["LICENSE", "LICENSE-ASSETS.txt", "CC-BY-4.0.txt"]) {
    copyFileSync(file, `${output}/${file}`)
  }
  const notices = [
    "node_modules/@fontsource-variable/manrope/LICENSE",
    "node_modules/@fontsource-variable/cormorant-garamond/LICENSE",
    "assets/licenses/Leipzig.txt",
  ]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n\n")
  writeFileSync(`${output}/fonts.txt`, notices)

  // Keep the edition credits and Vite's injected module preload helper
  // notice with standalone copies of the site.
  const editions = catalog.map(({ piece }) => {
    const { edition, source, license, licenseUrl, changes } = piece.credit
    return [piece.title, edition, source, license, licenseUrl, changes].filter(Boolean).join("\n")
  })
  const credits = [
    "Cadenza software · MIT (LICENSE)\nOriginal creative assets · CC BY 4.0 (LICENSE-ASSETS.txt)",
    "Score editions",
    ...editions,
    "Piano performances use retuned and mixed Salamander Grand Piano v3 samples by Alexander Holm, mapped by kinwie. https://github.com/sfzinstruments/SalamanderGrandPiano · https://creativecommons.org/licenses/by/3.0/",
    "Ensemble and orchestral performances use VSCO 2 Community Edition by Sam Gossner and Simon Dalzell, edited by Elan Hickler. https://versilian-studios.com/vsco-community/ · https://creativecommons.org/publicdomain/zero/1.0/",
    "For font licences see fonts.txt.",
    readFileSync("node_modules/vite/LICENSE.md", "utf8"),
  ]
  writeFileSync(`${output}/third-party.txt`, credits.join("\n\n"))
}
