<p align="center"><img src="assets/icon.svg" width="56" alt=""></p>

# Cadenza

**[Listen to Cadenza](https://cadenza.datarelic.dev/)** · [How it works](docs/architecture.md) · [Add a performance](docs/adding-music.md) · [Sources and licences](PROVENANCE.md)

Follow a piece of classical music from the first note to the last. Cadenza turns a written score into a sampled performance, moving notation and a scene you can explore by ear.

[![Grieg’s orchestra beneath the stone crown, with the current notes lit on four staves](tests/browser/orchestra.spec.ts-snapshots/tutti-chromium-linux.png)](https://cadenza.datarelic.dev/?piece=mountain-king)

Choose a painting to start listening. Open **Program notes** to jump to a passage, or drag the timeline to see how a chord fits together. Direct links open silently. Press **Play** when ready.

| [Piano](https://cadenza.datarelic.dev/?piece=bwv-846)                                                             | [Chamber ensemble](https://cadenza.datarelic.dev/?piece=brandenburg-2-andante)                                                   |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| ![Bach’s Prelude over an illuminated keyboard](tests/browser/visual.spec.ts-snapshots/opening-chromium-linux.png) | ![Four separate lines crossing the water in Bach’s Andante](tests/browser/ensemble.spec.ts-snapshots/andante-chromium-linux.png) |
| Follow each hand across 88 keys. The bars meet the keys at the instant of attack.                                 | Trace the oboe and flute by their open rings. The strings have solid centres.                                                    |

## Repertoire

| Performance                                                                                                      | Score                           | Listen for                                                   |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------ |
| [J. S. Bach · Prelude in C Major](https://cadenza.datarelic.dev/?piece=bwv-846)                                  | 35 measures                     | A low G under changing harmonies                             |
| [Erik Satie · Gymnopédie No. 1](https://cadenza.datarelic.dev/?piece=gymnopedie-no-1)                            | 78 measures                     | Two different endings to the same dance                      |
| [Frédéric Chopin · Revolutionary Étude](https://cadenza.datarelic.dev/?piece=revolutionary-etude)                | 84 measures                     | Racing bass notes beneath an octave melody                   |
| [Claude Debussy · Clair de lune](https://cadenza.datarelic.dev/?piece=clair-de-lune)                             | 72 measures                     | The shift to flowing arpeggios in measure 27                 |
| [W. A. Mozart · Eine kleine Nachtmusik, I. Allegro](https://cadenza.datarelic.dev/?piece=eine-kleine-nachtmusik) | 137 measures, each played twice | The fast strokes passing from second violin to viola at 0:14 |
| [Johann Pachelbel · Canon in D](https://cadenza.datarelic.dev/?piece=canon-in-d)                                 | 57 measures                     | Three entrances at about 0:08, 0:16 and 0:24                 |
| [J. S. Bach · Brandenburg No. 2, II. Andante](https://cadenza.datarelic.dev/?piece=brandenburg-2-andante)        | 65 measures                     | Violin at 0:02, oboe at 0:08 and flute at 0:13               |
| [Edvard Grieg · In the Hall of the Mountain King](https://cadenza.datarelic.dev/?piece=mountain-king)            | 88 measures                     | Brass and cymbals at 1:41, a lone drum roll at 2:32          |

On [small screens](tests/browser/orchestra.spec.ts-snapshots/seating-phone-chromium-linux.png), two selected staves follow the passage while the entire ensemble plays. The stage also responds to the system’s reduced motion setting.

## One score, one clock

At build time, Verovio engraves the MusicXML and expands repeats. TypeScript turns the resulting timeline into individual attacks. Python renders the instruments into a stereo recording. During playback, Web Audio supplies the time for both the SVG cursor and the Canvas 2D stage. Seek into a trill and the player can reconstruct that instant directly.

The site is static. A modern browser needs Web Audio, MP3 decoding, Canvas 2D and WebP. The selected recording decodes in memory, so a long work can take a moment to start. Playwright covers Chromium, Firefox and WebKit.

## Run locally

Use Node.js 24, pnpm 11.1.2, [uv](https://docs.astral.sh/uv/getting-started/installation/) and FFmpeg with `libmp3lame` and `libwebp`. The rendering scripts request Python 3.12 through uv.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL Vite prints after generation. The first run downloads packages and several hundred megabytes of verified instrument samples from GitHub, then renders all eight works. Allow several minutes. Later builds reuse the samples and unchanged mixes. No API keys or image service are needed.

| Command                          | Purpose                                                    |
| -------------------------------- | ---------------------------------------------------------- |
| `pnpm score`                     | Generate timelines without samples or audio tools          |
| `pnpm lint` and `pnpm typecheck` | Check formatting, lint rules and TypeScript                |
| `pnpm test`                      | Test notation, timing and player logic                     |
| `pnpm build`                     | Generate, type-check and bundle the static site in `dist/` |
| `pnpm preview`                   | Serve the last build locally                               |

See [Contributing](CONTRIBUTING.md) for audio, browser, accessibility and screenshot checks. The [architecture guide](docs/architecture.md) maps the source tree and explains the rendering decisions.

## Licence and credits

The original software and technical documentation use the [MIT licence](LICENSE). Cadenza’s [original creative assets](LICENSE-ASSETS.txt) are available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

You can reuse and adapt the creative work with credit. For example, credit **[Cadenza](https://cadenza.datarelic.dev/) by DataRelic, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)** and describe any changes.

The scores, samples and fonts have their own credits and terms. See [Provenance](PROVENANCE.md) or open **Program notes → Performance & credits** in the player for a particular work.
