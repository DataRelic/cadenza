# From a printed bar to an audible note

The score is the common source for the recording, the moving notation and the stage. A MIDI file would give us pitch and timing but lose information about which written voice to highlight. Cadenza keeps that association through engraving and sampling.

```mermaid
flowchart TD
    XML[MusicXML] --> V[Verovio]
    V -->|Time map and note IDs| P[Performance events]
    M[Piece manifest] -->|Phrasing and parts| P
    V -->|SVG and note positions| S[Score pages]
    P -->|Timed glyphs| S
    P --> R[Python sampler and mixer]
    W[Verified instrument samples] --> R
    R -->|Stereo MP3| A[Web Audio]
    A -->|Audible time| F[Current frame]
    P --> F
    F --> C[Canvas stage]
    F --> H[Cursor and highlights]
    S --> H
```

## Building the performance

[build.ts](../tools/build.ts) walks [the catalogue](../pieces/catalog.json) and checks each manifest against [the schema](../src/model.ts). The ordinary build starts with checked-in MusicXML. The separate [edition tools](../tools/editions/) reconstruct selected scores for review. They distinguish pitch alterations from printed accidentals. A sharp can remain in force in a bar without being printed a second time.

[engrave.ts](../tools/engrave.ts) imports the score with seeded identifiers and expands repeats. Every visit to a measure gets a playback index. For example, after bar 55 of Mozart, visit 56 takes us back to printed bar 1. A passage uses the visit index so that its two appearances can have different phrasing.

[perform.ts](../tools/perform.ts) converts score time to seconds. It scales each interval by the average of the reciprocal tempo multipliers at its endpoints. This preserves tempo changes in the source. Local rubato can move an onset within a measure but cannot reorder the events or move a barline.

The relationship between ink and sound runs both ways.

- A tie has one attack and successive highlighted heads. Two voices striking one piano key together also share a hammer strike. Sustain extends the sound independently of the ink.
- A trill or measured tremolo can give one head several attacks. [Ensemble articulation](../tools/articulation.ts) keeps two players in unison independent, even when they use the same sample library.
- A transposing part retains its written pitch for the score and its concert pitch for the sampler. A change of visible staves never changes the mix.

## Engraving for a small screen

The build produces layouts for one, two and four bars per system. Ensemble pages break at written jumps and changes of featured parts. The engraver measures distinct horizontal positions after layout. It can split a dense system in two, while a chord at a single position counts only once.

A narrow screen gets a fresh engraving of the selected pair of parts. Their IDs still refer to the full performance. [The score view](../src/score.ts) loads the appropriate layout, places labels at the measured staff centres and moves the cursor by interpolating between anchors. The cursor moves by a transform so the browser can leave the engraved page in place.

## Rendering sound

The [piano](../tools/piano.py), [ensemble](../tools/ensemble.py) and [orchestra](../tools/orchestra.py) renderers place samples on a 48 kHz stereo grid. Leading silence varies by take. Aligning the transient matters most when several instruments enter together. [The mixer](../tools/mix.py) adds a common room response and encodes a seekable MP3. The audio check decodes the final file to catch errors that a comparison of event times would miss.

[The sample cache](../tools/sample_cache.py) checks Git blob IDs before use and replaces downloads atomically. Samples live under `${XDG_CACHE_HOME:-$HOME/.cache}/cadenza/`. Intermediate timelines and mixes live in `.generated/`. A mix key includes the events, tags, settings, sample indexes and rendering code. After a toolchain change, remove the local `.generated/` directory to force a fresh render. Encoder versions can affect output bytes.

## Listening and seeking

[The player](../src/main.ts) shares one [audio transport](../src/audio.ts) across works. Selecting a work cancels the previous download and invalidates pending starts. Browsing the collection during playback preserves the current session. Direct links and history navigation start silently.

The transport estimates which audio frame has reached the output. It advances a fresh hardware timestamp by its age, except when the timestamp already accounts for the device delay. It falls back to reported latency when the timestamp is unusable. A decoder that retains MP3 priming needs an extra offset. At the end of a work the last buffer may still be audible after the source has finished, so switching on repeat can require a new source.

[frameAt](../src/music.ts) reconstructs the active notes, visible trails and highlighted heads at any instant. [The keyboard](../src/piano.ts) and [falling notes](../src/roll.ts) share key geometry. [Chamber lines](../src/ensemble.ts) and [orchestral desks](../src/orchestra.ts) use the same time and different spatial layouts. Particle positions depend on event time, so seeking to the same instant produces the same scene even after a dropped frame.

## Static output

Vite copies the generated catalogue, artwork, events, scores, audio and notices into `dist/` alongside the application bundle. Serve it at the origin root. Revalidate HTML and the catalogue, cache content-hashed assets for longer, and enable compression for the large score JSON files. Only trusted build output should supply the SVG inserted by the player.
