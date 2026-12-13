# Adding a performance

A work is a directory under `pieces/` and one entry in [catalog.json](../pieces/catalog.json). The catalogue order determines the default for the full playback test. Use a unique lowercase slug with digits and hyphens as needed.

1. Establish redistribution rights for the **edition**, the painting and any new recordings. Record the source, author, licence, changes and checksums in [PROVENANCE.md](../PROVENANCE.md). Public-domain music can have a protected modern transcription.
2. Start from the closest existing [manifest](../src/model.ts). Keep the MusicXML and WebP files beside it. Use only reviewed inputs. The player inserts generated SVG into the document, and LilyPond sources can execute code during conversion.
3. Run `pnpm score` to validate and engrave without downloading samples. Inspect `.generated/<slug>.json` for the played measure order, sounding pitches and notehead IDs. This command leaves the browser catalogue unchanged.
4. Run `pnpm dev`, open `/?piece=<slug>` and compare the first attack, repeats, page turns and last release with the source. Resize across all three layouts. Test a seek into a sustained note and a passage change.
5. Add musical assertions like [these](../tests/canon.test.ts), check the visible and embedded credits and follow the [review checklist](../CONTRIBUTING.md). Update the repertoire table and review any gallery changes.

## Piano

Use [Satie](../pieces/gymnopedie-no-1/piece.json) as a template. The gallery preview is generated from the stage painting.

- Number staves as in the imported Verovio score. Each note inherits the part ID, family and instrument associated with its staff. For cross-staff writing, list the MusicXML voice numbers belonging to each hand in `voices`. In their absence the colour follows the printed staff.
- The optional `scene` sets the stage colours, the focal point in percentages, desktop zoom, the number of seconds of upcoming music and the atmosphere. Available effects are `dust`, `fireflies`, `rain` and `petals`. The two hand colours live with the staves.
- Count analysis ranges in unfolded playback order from 1, with no gaps or overlaps. Printed numbers are kept separately.
- Each phrasing point is `[measure + fraction, local tempo multiplier, velocity]`. A single point `[[1, 1, 58]]` follows the source tempo. Set `accent` and `rubatoMs` to `[0]` for neutral shaping. Timing offsets interpolate between slots. Each accent applies to one slot of the measure. The first timing value must be zero. Leave space in `tailSec` for the room to decay.
- Include `performance.piano` for shared-key merging, touch, sustain and mixing. `lowerBalance` and `melodyBoost` are velocity adjustments. Each pedal entry is `[first measure, last measure, changes per measure]`, with inclusive measures. Unlisted measures have no added sustain. `releaseSec`, `room` and `gainDb` control decay, reflections and final gain.
- Run `pnpm generate` after changing piece data. Inspect ties, repeats, page turns and the ending at all three score widths. Review and refresh the gallery snapshots when the collection changes.

The Satie, Chopin and Debussy works use MusicXML transcribed from the [specific Mutopia editions](../tools/editions/sources.json). To independently reproduce those files, run `uv run --script tools/editions/convert.py`. It checks the source hashes, compiles the scores in temporary directories, checks the attack sets and compares the output byte for byte. Pass `--write` to replace the converted XML intentionally. Ordinary site builds need only the checked-in XML.

## Chamber ensemble

Use [Bach](../pieces/brandenburg-2-andante/piece.json), [Mozart](../pieces/eine-kleine-nachtmusik/piece.json) or [Pachelbel](../pieces/canon-in-d/piece.json) with `presentation: "ensemble"` and `performance.ensemble`. Keep the MusicXML part IDs and ordering. The stage is designed for four concert-pitch lines, each with a local staff numbered 1, a name, colour, stereo position and balance. Give every player a distinct ID even when three play the same instrument. The instrument name selects a silhouette in the score margin.

| Family     | Instrument                 | Sound and animation                                                                                  |
| ---------- | -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `strings`  | `Violin`, `Viola`, `Cello` | The default is a section. A violin with `solo: true` uses a single player. Slurs lift the bow trace. |
| `woodwind` | `Flute`, `Oboe`            | Write one pitch at a time. Slurs connect the air across notes, and long notes use recorded vibrato.  |

Choose the room and gain in `performance.ensemble`. The optional `trillRate` is the number of alternating notes per second. A fermata allows time to settle on the written pitch. Omit the rate for short, fixed turns. The stage draws a reflection under the bass. Set `scene.atmosphere` to `dust` for drifting light in the upper part of the landscape.

Every passage supplies a `focus` pair of part IDs. Use `heading` at a major formal division or repeat to group the program and mark the timeline. Bar numbers in the interface follow the printed edition. Cue positions and phrasing count every played bar, including repeats. Use `credit.changes` to describe adaptations in both the on-screen credits and the MP3 metadata.

Run `uv run --script tools/editions/andante.py`, `uv run --script tools/editions/serenade.py` and `uv run --script tools/editions/canon.py` to check the pitches and onset positions against LilyPond’s temporary output and compare the resulting MusicXML byte for byte. The Andante has 982 written attacks for 987 heads. Its trills bring the performance to 1,172 attacks. The Canon has 1,956 attacks for 1,962 printed heads.

## Orchestra

Use [Grieg’s manifest](../pieces/mountain-king/piece.json) with `presentation: "orchestra"` and `performance.ensemble`. Keep the part IDs, staff order and written transpositions in MusicXML. One event can carry both `writtenPitch` and concert `pitch`. Enter one local staff per part. Paired winds may share a chord stem. The renderer supports short and sustained notes, pizzicato strings, muted horns, drum strikes, cymbal clashes and continuous timpani rolls.

- Assign every part to one position in the two `seating` rows. The order within a row is left to right. Adjacent desks of one family stay together on the smaller stage. Use the same instrument for the parts sharing a position.
- Select four distinct `staves` per passage. Pick two of them for `focus`. The selection determines what is printed. The full performance plays at every width.
- Each `scene.lights` entry supplies a colour, position and radius relative to the original artwork. A `family` can drive an individual light. Choose `point` for focused light, `wash` for a broad glow, `jewel` for a glint or `arch` for the origin of reflected light and sparks. Set `atmosphere` to `embers` for the fire effects.
- Run `python3 tools/editions/mountain_king.py` to check the MusicXML against the transcription. Add `--write` to regenerate the score, or `--scan path/to/score.pdf` to check the source scan’s checksum. Run `python3 tools/orchestra_sources.py` to compare the additional recordings index to the pinned upstream tree.
