import { describe, expect, it } from "vitest"
import { audibleTime, playbackTime, priming } from "../src/audio.ts"
import { cursorAt, measureAt, pianoKeys } from "../src/music.ts"
import { layoutFor } from "../src/score.ts"

describe("the piano", () => {
  it.each([320, 1365, 1920, 2534.5])(
    "places all black keys between the correct naturals at width %f",
    (width) => {
      const keys = pianoKeys(width)
      expect(keys).toHaveLength(88)
      expect(keys.filter((k) => k.black)).toHaveLength(36)
      expect(keys[0]).toMatchObject({ pitch: 21, x: 0 })
      expect(keys[87].pitch).toBe(108)
      expect(keys[87].x + keys[87].width).toBeCloseTo(width)
      let natural = 0
      for (const [i, key] of keys.entries()) {
        expect(key.pitch).toBe(21 + i)
        if (key.black) {
          expect(keys[i - 1].black || keys[i + 1].black).toBe(false)
          expect(key.center).toBeCloseTo(keys[i + 1].x)
          expect(key.width).toBeLessThan(width / 52)
        } else {
          expect(key.center).toBeCloseTo(((natural + 0.5) * width) / 52)
          natural++
        }
      }
      expect(natural).toBe(52)
      expect(keys[60 - 21].center).toBeCloseTo((23.5 * width) / 52)
      expect(keys[66 - 21].center).toBeCloseTo((27 * width) / 52)
    },
  )
})

describe("audio clock", () => {
  it("keeps the latency correction in timestamps derived from the same clock reading", () => {
    const clock = {
      currentTime: 3.1,
      baseLatency: 0,
      outputLatency: 0.048,
      getOutputTimestamp: () => ({ contextTime: 3.052, performanceTime: 452 }),
    }
    expect(audibleTime(clock, 500)).toBeCloseTo(3.052, 6)
    // A genuine pair can arrive on the same device with a much fresher reading.
    clock.getOutputTimestamp = () => ({ contextTime: 3.031, performanceTime: 493 })
    expect(audibleTime(clock, 500)).toBeCloseTo(3.038, 6)
  })
  it("extrapolates the output device timestamp without counting latency twice", () => {
    const clock = {
      currentTime: 3.1,
      baseLatency: 0.01,
      outputLatency: 0.05,
      getOutputTimestamp: () => ({ contextTime: 3, performanceTime: 500 }),
    }
    expect(audibleTime(clock, 514)).toBeCloseTo(3.014)
    expect(audibleTime(clock, 448)).toBeCloseTo(2.948)
    expect(audibleTime(clock, 640)).toBeCloseTo(3.1)
    expect(audibleTime(clock, 1900)).toBeCloseTo(3.04)
  })
  it("handles absent and uninitialized timestamps and latency", () => {
    expect(audibleTime({ currentTime: 3.7, baseLatency: 0.01 }, 123)).toBeCloseTo(3.69)
    expect(audibleTime({ currentTime: 0, outputLatency: 0.3 }, 100)).toBe(0)
    expect(
      audibleTime(
        { currentTime: 2, getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }) },
        500,
      ),
    ).toBe(2)
  })
  it("compensates retained LAME priming only on decoders which need it", () => {
    expect(priming(132.84, 132.809924)).toBeCloseTo(0.02302, 5)
    expect(priming(132.80993, 132.809924)).toBe(0)
  })
  it("uses the absolute offset even after many loop boundaries", () => {
    expect(playbackTime(-0.15, 10, 120, true)).toBe(10)
    expect(playbackTime(120 * 5000 + 90.05, 30, 120, true)).toBeCloseTo(0.05, 7)
    expect(playbackTime(120, 1, 120, false)).toBe(120)
  })
})

describe("sheet music", () => {
  it("uses printed positions between attacks rather than even note spacing", () => {
    const page = {
      svg: "",
      ratio: 6,
      from: 1,
      to: 1,
      anchors: [
        [0, 0.2],
        [1, 0.3],
        [1.5, 0.7],
        [2, 1],
      ] as [number, number][],
    }
    expect(cursorAt(page, -1)).toBe(0.2)
    expect(cursorAt(page, 0.5)).toBeCloseTo(0.25)
    expect(cursorAt(page, 1.25)).toBeCloseTo(0.5)
    expect(cursorAt(page, 4)).toBe(1)
  })
  it("chooses the measure starting on an exact barline and holds the last one through decay", () => {
    const measures = [
      { index: 1, number: "1", startSec: 0, endSec: 2 },
      { index: 2, number: "2", startSec: 2, endSec: 7 },
    ]
    expect(measureAt(measures, 1.999999)).toEqual(measures[0])
    expect(measureAt(measures, 2)).toEqual(measures[1])
    expect(measureAt(measures, 8)).toEqual(measures[1])
  })
  it("adapts the measure count to phones, tablets and wider screens", () => {
    expect(layoutFor(390, 844)).toBe(1)
    expect(layoutFor(768, 1024)).toBe(2)
    expect(layoutFor(844, 390)).toBe(4)
    expect(layoutFor(1280, 720)).toBe(4)
  })
})
