# Asset provenance

A public-domain composition can have a separately protected edition, sample recording or arrangement. The table covers the material used here. The detailed records below identify each edition, transformation and source file. In the player, open **Program notes → Performance & credits**.

| Material                                                          | Terms and distribution                                                                                                                                                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original software, build tools, tests and technical documentation | [MIT](LICENSE) © 2026 DataRelic. Retain the copyright and permission notice.                                                                                                                               |
| Original creative assets                                          | [CC BY 4.0](LICENSE-ASSETS.txt) to the extent DataRelic holds rights. Includes graphics, screenshots, programme notes, editorial contributions and rendered performances. [Full terms](CC-BY-4.0.txt).     |
| Compositions                                                      | Historical works treated as public domain. Check local rules for the specific edition and country of reuse.                                                                                                |
| Prelude, BWV 846                                                  | Noctave MusicXML under [CC0](https://creativecommons.org/publicdomain/zero/1.0/).                                                                                                                          |
| Satie, Chopin, Debussy, Mozart and Bach’s Andante                 | Mutopia transcriptions marked public domain. Retain the source records when adapting these listening editions.                                                                                             |
| Canon in D                                                        | Michael Fischer v. Mollard’s edition under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Carry the author, source, licence and adaptation details with copies of the score and derived media. |
| Grieg                                                             | New listening transcription from the historical Peters score. The source scan is excluded.                                                                                                                 |
| Salamander piano                                                  | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Keep the recording and mapping credits, source, licence and changes with derived material including the piano mixes.                            |
| VSCO 2 Community Edition                                          | [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The recording credits are retained.                                                                                                             |
| Fonts and engraving                                               | SIL OFL 1.1 font notices in `fonts.txt`. Verovio is a build tool.                                                                                                                                          |

The repository includes MusicXML, sample indexes, WebP paintings and regression images. A build fetches individual recordings and creates the MP3s, responsive scores and thumbnails. **Keep the credits with the output.** Each MP3 includes the performance licence and sample attribution. The Canon also carries the edition credit in its description. A screenshot or extracted score may lose the surrounding credits, so supply them separately when needed. Third-party terms continue to apply independently of any rights in Cadenza’s own contributions.

## Johann Sebastian Bach · BWV 846, Prelude in C Major

Bach’s composition is in the public domain. The work opens Book I of _The Well-Tempered Clavier_ (1722). Cadenza uses the 35-measure [Noctave edition](https://noctavepiano.com/en/sheet-music/bach-prelude-bwv846/), dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The rights and source statements are preserved inside [score.musicxml](pieces/bwv-846/score.musicxml).

Noctave converted the public-domain [Mutopia Project LilyPond source](https://www.mutopiaproject.org/ftp/BachJS/BWV846/wtk1-prelude1/wtk1-prelude1.ly). Its history credits Shay Rojansky, Han-Wen Nienhuys, Tobias Erbsland and Javier Ruiz-Alma. The upstream header marks the engraving as public domain.

The stored XML is the unmodified `score.musicxml` member of [Noctave’s compressed MusicXML download](https://noctavepiano.com/partitions/bach-prelude-bwv846/bach-prelude-bwv846.mxl). These SHA-256 values identify the files used for this release.

| File          | SHA-256                                                            |
| ------------- | ------------------------------------------------------------------ |
| Original MXL  | `1bfe6a105c2285cf22eb13a0d0c3bd46cd8a6c39a7158ce0545d5e5662b55049` |
| Extracted XML | `69da25df5759cfd1565e439917af1ac20fabfe7eafab03f81d72594e9b4c2bbc` |

The build suppresses the printed part label and redundant metronome marking while retaining the underlying tempo. Cadenza’s analysis, descriptive text, phrasing, timing variations and dynamics were authored for this performance. All sound and notation derive from this XML.

## Three additional piano editions

The compositions are in the public domain. The Mutopia Project also marks each of the following digital editions as public domain. Its [licence notes](https://www.mutopiaproject.org/legal.html#publicdomain) describe the dedication. Each linked source file contains its own credit and rights statement.

| Work and edition                                                                                                                                | Source                                                                                                                                                 | Cadenza score                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| [Erik Satie · Gymnopédie No. 1](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=37) · Evin Robertson, 14 December 2014                  | [LilyPond](https://www.mutopiaproject.org/ftp/SatieE/gymnopedie_1/gymnopedie_1.ly) · Dover reproduction of the original, excluding modern translations | [78 bars](pieces/gymnopedie-no-1/score.musicxml), both endings written out            |
| [Frédéric Chopin · Étude in C minor, Op. 10 No. 12](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=743) · Roland Goretzki, 15 May 2018 | [LilyPond](https://www.mutopiaproject.org/ftp/ChopinFF/O10/op-10-12-wfi/op-10-12-wfi.ly) · Peters, Herrmann Scholtz, 1900b                             | [84 bars](pieces/revolutionary-etude/score.musicxml)                                  |
| [Claude Debussy · Clair de lune](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1778) · Keith OHara, 21 December 2010                  | [LilyPond](https://www.mutopiaproject.org/ftp/DebussyC/L75/debussy_Ste_Bergamesq_Clair/debussy_Ste_Bergamesq_Clair.ly) · E. Fromont, 1905              | [72 bars](pieces/clair-de-lune/score.musicxml), third movement of _Suite bergamasque_ |

[The source index](tools/editions/sources.json) pins the three upstream LilyPond files by SHA-256. [The converter](tools/editions/convert.py) uses LilyPond 2.25.12 and [a voice listener](tools/editions/voice.ily) to extract the notes and notation. A temporary rendition from the same compiler is checked with mido 1.3.3 and discarded. Run `uv run --script tools/editions/convert.py` to reproduce and verify the checked-in XML files.

| MusicXML            | SHA-256                                                            |
| ------------------- | ------------------------------------------------------------------ |
| Gymnopédie No. 1    | `3113ec7f1e5df5b3cfc1ea97518784afad99572230167c89a43f2074edcb8370` |
| Revolutionary Étude | `35500232bcdac69b582c2be209195835c337df2cbc44e4293fbd924eac132655` |
| Clair de lune       | `e9bfce11915f182da6161353029a6af9e2ef1d48d3fa2c12cbe5a91f2fa1052d` |

These are listening editions. The conversion retains pitches, durations, ties, grace notes, rolled chords, tuplets, slurs and cross-staff writing. It resets beams, clefs and layout for the live strip and omits such material as fingerings, editor commentary, most text directions and hairpins. The new performance choices, including the relative tempos, rubato, dynamics, balance, pedalling, room sound and passage descriptions, were authored for Cadenza.

## Mozart · Eine kleine Nachtmusik, K. 525, I. Allegro

The composition dates from 1787. [Mutopia 2230](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2230) credits Mike Blackstock for the transcription of the 1883 Breitkopf & Härtel edition and designates the digital edition [public domain](https://www.mutopiaproject.org/legal.html#publicdomain). The [LilyPond source archive](https://www.mutopiaproject.org/ftp/MozartWA/KV525/MozartWA-KV525/MozartWA-KV525-lys.zip) has SHA-256 `911a4a0909174b6bae6068d3f4d2cb73e615f24f5d46ca2663336f2049bf4b24`.

[The converter](tools/editions/serenade.py) reads only the first movement’s violin I, violin II, viola and cello parts. It checks every pitched onset against temporary MIDI compiled from those parts, then writes [MusicXML](pieces/eine-kleine-nachtmusik/score.musicxml), SHA-256 `314aa581b47a0f2950c15392a512672b8137e1385e2945d9791705823a09c021`. Run `uv run --script tools/editions/serenade.py` to reproduce and verify the conversion. The temporary MIDI stays out of playback and distribution.

The listening edition preserves the two written repeats, ties within chords, trills, grace notes and measured tremolo. Beaming and spacing are adapted for the strip. The auxiliary pitches for trills, bowing, timing, dynamics, section balance, room response and listening cues are Cadenza’s interpretation. The four string parts play the 137 written measures twice, first bars 1–55 and then bars 56–137.

## Pachelbel · Canon in D, P. 37

The composition is in the public domain. The edition is [Canon per 3 Violini e Basso](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=2047), LilyPond © 2015 Michael Fischer v. Mollard, Mutopia-2015/09/02-2047, licensed under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). The [LilyPond archive](https://www.mutopiaproject.org/ftp/PachelbelJ/Canon_per_3_Violini_e_Basso/Canon_per_3_Violini_e_Basso-lys.zip) has SHA-256 `ff8ff9c026f3596844929a5c1a88ba19318c466be5005978f5acbeea81e16272`. Mutopia gives 1694 and [IMSLP’s entry for P. 37](https://imslp.org/wiki/Canon_and_Gigue_in_D_major%2C_P.37_%28Pachelbel%2C_Johann%29) gives approximately 1680. The player uses the broader date “Late 17th century”.

[The converter](tools/editions/canon.py) and [shared ensemble transcription code](tools/editions/ensemble_parts.py) read the three violin parts, their shared music and the cello part. Cadenza expanded the opening rests into individual measures, wrote out the 28 repetitions of the bass, regrouped beams by beat and reset the layout. The [MusicXML](pieces/canon-in-d/score.musicxml) has SHA-256 `dae1863271e0632f378c443bd977ae57b531dc398310d97b6bc6d1cad2392fcb`. Run `uv run --script tools/editions/canon.py` to verify every attack against a temporary compilation and reproduce the score byte for byte.

The [listening edition](pieces/canon-in-d/piece.json) uses the source tempo of 55 as a reference. Cadenza supplied the phrasing, dynamics, stereo positions, mix, passage descriptions and focus pairs. Attribution, source, licence and changes appear in the credits and MP3 metadata. The recording uses the section samples below.

## Johann Sebastian Bach · Brandenburg Concerto No. 2, BWV 1047, II. Andante

The composition is in the public domain. The [Netherlands Bach Society](https://www.bachvereniging.nl/en/bwv/bwv-1047) describes the dedication of the six concertos in 1721 and the three soloists in the middle movement. The catalogue year refers to that dedication. [Mutopia 1680](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1680) identifies Wilhelm Rust’s 1871 Bach-Gesellschaft edition, volume 19, and marks Andy Vaught’s LilyPond transcription as [public domain](https://www.mutopiaproject.org/legal.html#publicdomain). The [LilyPond source archive](https://www.mutopiaproject.org/ftp/BachJS/BWV1047/brandenburg_2/brandenburg_2-lys.zip) has SHA-256 `196183c49ab01839c36792e27556566e4df472b6ee4d3f368fa535ee5d0bc662`.

[The converter](tools/editions/andante.py) reads the four named voices of the second movement. Run `uv run --script tools/editions/andante.py` to reproduce the [MusicXML](pieces/brandenburg-2-andante/score.musicxml), SHA-256 `11d003968ad02f9c76600fbd2af05740dc1fcb28c53454c6956aa0c1ee355e50`. The timing, phrasing, neighbouring pitches in trills, instrument choices and mix are Cadenza’s. A modern concert flute carries the recorder part, alongside oboe and solo violin. The cello section plays the written continuo line. This arrangement omits a keyboard realization. The printed and sounding notes use concert pitch.

All six LilyPond conversions distinguish [sounding alterations](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/alter/) from [printed accidentals](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/accidental/).

## Edvard Grieg · Peer Gynt Suite No. 1, Op. 46, IV

The movement and the Peters orchestral edition are public domain. The [IMSLP entry](https://imslp.org/wiki/Peer_Gynt_Suite_No.1,_Op.46_(Grieg,_Edvard)) lists [score 521719](https://imslp.org/wiki/Special:ReverseLookup/521719), Leipzig, C. F. Peters, 1888, plate 7188, in a later Dover reprint. Pages 22–37 of the [reference scan](https://musescore.org/sites/musescore.org/files/2025-07/IMSLP521719%20-%20Peer%20Gynt%20Suite%20No.1%2C%20Op.46%20%28Grieg%2C%20Edvard%29%20-%20Complete%20-%20Complete%20Score.pdf) supplied the written music. Scan SHA-256 `01d26771a8a192f14ec092ced4d717cec13f26903c6a35559030eaa89d409154`. The app distributes its own engraving. The scan is not part of the site. [Mutopia 1888](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1888), Grieg’s piano arrangement in the 1918 University Society edition encoded by Coyau and marked public domain, was a melodic cross-check. Its LilyPond file has SHA-256 `5ce52c65f3a019062baa72d8c85313274d2542dbf68a759d8712df4bea827b95`.

[The hand transcription](tools/editions/mountain_king.py) and [score writer](tools/editions/orchestral_xml.py) produce the [listening edition](pieces/mountain-king/score.musicxml), SHA-256 `6c09f011a6e305e8f049d75804e47523a36ebd7124cc7a56b15bd5e092c6e245`. The 88 bars include 20 staves, with grouped players, editorial inner doublings, timed approach notes, written-out turns and continuous drum rolls. The accelerando, dynamic curve, playback articulations, changing score selection and mix are Cadenza’s interpretation. The arrangement uses muted horn samples for hand-stopping and the low register of the recorded tenor trombone for bass trombone. Solo violin samples extend the section’s upper register. All sound comes from individual instrument samples.

## Recorded strings and woodwinds

[VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/) is released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The recordings are by Sam Gossner and Simon Dalzell, edited by Elan Hickler. The [pinned sample tree](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e) supplies short strokes and sustained vibrato for the violin, viola and cello sections and the solo violin, plus short, sustained and vibrato recordings for flute and oboe. The [index](tools/vsco_sources.json) contains 475 paths and Git blob IDs. Run `python3 tools/vsco_sources.py` to verify it online, or add `--write` to regenerate it.

[The ensemble renderer](tools/ensemble.py) uses 151 of those WAVs in Mozart, 84 in Pachelbel and 197 in Bach’s Andante. The [sampler](tools/sampler.py) identifies pitch and attack, trims the lead-in and resamples. [Bows](tools/strings.py) and [breaths](tools/woodwinds.py) have separate attacks and sustained tones. The solo violin’s long samples label middle C as C4, one octave higher in the filenames than the short samples. The mapping accounts for this difference. Stereo positioning and gain come from the individual parts in each manifest. The [shared room and mastering chain](tools/mix.py) produces the final 48 kHz, 224 kbit/s stereo MP3. The credits travel with the file.

## Recorded orchestral instruments

The [orchestral index](tools/orchestra_sources.json) pins an additional 826 WAVs from the same [VSCO 2 CE revision](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e), released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Verify it with `python3 tools/orchestra_sources.py` or regenerate it with `--write`. [The orchestral renderer](tools/orchestra.py) uses 432 distinct recordings across both indices. They cover bowed and plucked strings, piccolo, flute, oboe, clarinet, bassoon, horn, trumpet, trombone, tuba, timpani, bass drum and cymbals. Only the selected takes are downloaded and the original WAVs stay in the local build cache.

## Recorded piano

**Salamander Grand Piano v3** by Alexander Holm, remapped to SFZ with FLAC samples by kinwie, is available under [Creative Commons Attribution 3.0 Unported](https://creativecommons.org/licenses/by/3.0/). See [the original recording project](https://archive.org/details/SalamanderGrandPianoV3), [the pinned distribution](https://github.com/sfzinstruments/SalamanderGrandPiano/tree/3382bf9496bba2486f5ab0de55a264d1dfc38404) and [its licence](https://github.com/sfzinstruments/SalamanderGrandPiano/blob/3382bf9496bba2486f5ab0de55a264d1dfc38404/LICENSE).

The [index](tools/piano_sources.json) is derived from kinwie’s SFZ mapping in the linked Salamander distribution. It pins the recording files, pitch centres, signed retuning values and offset depths for 30 roots and 16 velocity layers at revision `3382bf9496bba2486f5ab0de55a264d1dfc38404`. Run `python3 tools/index_piano.py` to verify it online against the upstream Git tree. Its `--write` option rebuilds the index. [The downloader](tools/piano_sources.py) requests only the required samples and verifies their Git blob IDs on every use.

[The renderer](tools/piano.py) draws on 110 distinct recordings across these performances. Bach and Satie each use 33 samples, Chopin uses 87 and Debussy uses 70. It locates the hammer transients, trims lead-in, applies the retuned mapping, resamples by up to one semitone, balances the stereo image, shapes the dynamics and releases, and adds a synthetic room response. A linked stereo gain curve protects the peaks in the new mixes. The final mixes are encoded as 48 kHz stereo MP3 at 224 kbit/s. Cadenza created each performance from its notated events. No third-party performance recording or MIDI file is bundled. The attribution also travels in each MP3 comment.

## Typography and engraving

| Asset              | Source and licence                                                                                                                                        | Use                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Cormorant Garamond | [The Cormorant Project Authors](https://github.com/CatharsisFonts/Cormorant) · SIL OFL 1.1                                                                | Normal and italic Latin variable WOFF2 from `@fontsource-variable/cormorant-garamond` 5.3.1 |
| Manrope            | [The Manrope Project Authors](https://github.com/googlefonts/manrope) · SIL OFL 1.1                                                                       | Latin variable WOFF2 from `@fontsource-variable/manrope` 5.3.2                              |
| Leipzig            | [RISM’s Leipzig font](https://github.com/rism-digital/leipzig/tree/55c1281c708ae8b60c2d745a603504b4161ba82f) · [SIL OFL 1.1](assets/licenses/Leipzig.txt) | Music glyphs in the engraved SVG                                                            |
| Verovio            | [Verovio](https://github.com/rism-digital/verovio) 6.4.1 · LGPL-3.0-only                                                                                  | Unmodified build-time WASM engraver                                                         |

The font notices ship at `/fonts.txt`. The two text font licence files come from the locked packages. The music font notice is stored in this repository. Verovio runs during generation. The browser receives SVG notation and timing anchors.

## Software and generated files

The [lockfile](pnpm-lock.yaml) pins the JavaScript packages. Run `pnpm licenses list` after installation for the installed platform’s licence inventory. TypeScript, Zod, xmldom, Verovio, the test runners and the linters are development dependencies. The static bundle includes Vite’s module preload helper. The build copies the installed Vite licence file along with the edition and sample credits to `third-party.txt`.

The renderers use NumPy, SciPy, SoundFile and FFmpeg. Optional edition verification uses LilyPond and mido. These tools run locally. Neither tool binaries nor their environments are part of the static site. Redistributing a toolchain or sample cache would require a separate review.

## Artwork and graphics

The eight panoramas were generated for Cadenza with OpenAI image generation. The checked-in WebP files are the build inputs. [The build](tools/build.ts) derives a gallery preview up to 960 pixels wide using Lanczos scaling and libwebp quality 86. Wide views can use the full painting. All animated lights, labels and notation are rendered separately.

| Painting                                                      | WebP SHA-256                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------ |
| [Still Water](pieces/bwv-846/stillwater.webp)                 | `04e17b424e5439bb1c2770c418f9a35a9f6fbc440f8f03b2909488f13749caab` |
| [The Swan](pieces/gymnopedie-no-1/swan.webp)                  | `3b2e8379b19f968870548fde8edaf227311a59039a9f9de85196892f930ee475` |
| [The Beacon](pieces/revolutionary-etude/beacon.webp)          | `742df931559842e7cc7bbf9fd4920ccc3396334775bf94a40f8388cd674ee4a4` |
| [The Wisteria Garden](pieces/clair-de-lune/wisteria.webp)     | `1c0b87ce2056eb51a0c51673969a0d4109c3550e605ac28cd19c30756f1d7c3e` |
| [The Belvedere](pieces/eine-kleine-nachtmusik/belvedere.webp) | `f43c6d27c56460304b9375999dcac4aa17059aa4e11397a2af1249266e702528` |
| [Three Arches](pieces/canon-in-d/dawn.webp)                   | `2af5a5bc47f3474ad55252f955bfeb244e9552f336b23aebeea8ffae5a66955d` |
| [The Glade](pieces/brandenburg-2-andante/glade.webp)          | `ea0bbd938ee3e4e7d4a1e5d642d6092547513c448a77a0440bfd46cfff3bc62b` |
| [The Hall](pieces/mountain-king/hall.webp)                    | `c46facf44153fac7a41baa025c302f004992990c6b385d7b632c54766fce1705` |

- [The five-line flourish](assets/flourish.svg) above the collection is an original SVG drawn for Cadenza.
- The orchestral instrument and grand piano [silhouettes](index.html) are original SVG drawings for Cadenza.
- The [lyre](assets/icon.svg), player icons, [paper texture](assets/fibre.svg), [stage shading](assets/shade.svg), piano, lights and particles were drawn or programmed for Cadenza. The repository’s regression images are screenshots of Cadenza’s own rendering.
- When sharing a painting or screenshot, credit [Cadenza by DataRelic](https://cadenza.datarelic.dev/), link [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and indicate any changes. Retain relevant edition credits when the score appears in the image.
