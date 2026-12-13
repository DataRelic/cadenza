import type { CatalogueEntry } from "./model.ts"

export type Status = "ready" | "loading" | "playing" | "paused" | "ended" | "error"

const START_LEAD = 0.008

interface Clock {
  currentTime: number
  outputLatency?: number
  baseLatency?: number
  getOutputTimestamp?: () => AudioTimestamp
}

/** Read the audio frame reaching the output. Extrapolate only from a fresh
 * hardware timestamp. Some browsers expose the method but return all zeros. */
export function audibleTime(clock: Clock, now: number) {
  const stamp = clock.getOutputTimestamp?.()
  const latency = clock.outputLatency ?? 0
  const base = clock.baseLatency ?? 0
  if (stamp?.contextTime && stamp.performanceTime) {
    // Firefox synthesizes both values by subtracting outputLatency. Adding
    // the timestamp age back would put the keys ahead by that whole delay.
    if (!base && latency > 0 && Math.abs(clock.currentTime - latency - stamp.contextTime) < 1e-6)
      return stamp.contextTime
    const age = (now - stamp.performanceTime) / 1000
    if (age > -0.5 && age < 0.25) return Math.min(clock.currentTime, stamp.contextTime + age)
  }
  return Math.max(0, clock.currentTime - latency - base)
}

export function playbackTime(elapsed: number, offset: number, duration: number, loop: boolean) {
  const position = offset + Math.max(0, elapsed)
  return loop ? position % duration : Math.min(position, duration)
}

// This master uses 48 kHz LAME with a Xing header. Some WebKit decoders
// retain both encoder and decoder priming plus end padding. Seek past
// the 576 + 529 leading source frames only when the decoder retained them.
export function priming(decodedDuration: number, duration: number) {
  const delay = 1105 / 48000
  return decodedDuration - duration >= delay - 0.0001 ? delay : 0
}

export class Transport {
  private track?: Pick<CatalogueEntry, "audio" | "durationSec">
  private context?: AudioContext
  private buffer?: Promise<AudioBuffer>
  private download?: AbortController
  private master?: GainNode
  private voice?: { source: AudioBufferSourceNode; gain: GainNode; start: number }
  private offset = 0
  private generation = 0
  private level = 0.85
  private repeat = false
  status: Status = "ready"
  onChange = () => {}

  get duration() {
    return this.track?.durationSec ?? 0
  }

  /** Swap the score and transport in one task. The audio session, repeat
   * and volume belong to the listener and survive the change of piece. */
  select(track?: Pick<CatalogueEntry, "audio" | "durationSec">) {
    this.generation++
    this.silence()
    this.download?.abort()
    this.download = undefined
    this.buffer = undefined
    this.track = track
    this.offset = 0
    this.status = "ready"
  }

  get time() {
    if (!this.voice || !this.context) return this.offset
    const elapsed = audibleTime(this.context, performance.now()) - this.voice.start
    return playbackTime(elapsed, this.offset, this.duration, this.repeat)
  }

  get looping() {
    return this.repeat
  }
  set looping(value: boolean) {
    if (this.repeat === value) return
    if (this.voice && this.context) {
      const now = audibleTime(this.context, performance.now())
      const { source } = this.voice
      if (now >= this.voice.start) {
        this.offset = playbackTime(now - this.voice.start, this.offset, this.duration, this.repeat)
        this.voice.start = now
      }
      // The last audio may already be queued on the device. Changing loop
      // on a spent source would let the display repeat in silence.
      const end = this.voice.start + this.duration - this.offset
      if (value && source.buffer && this.context.currentTime + START_LEAD >= end) {
        this.offset = 0
        this.begin(source.buffer, true)
      } else source.loop = value
    }
    this.repeat = value
    this.onChange()
  }

  get volume() {
    return this.level
  }
  set volume(value: number) {
    this.level = Math.max(0, Math.min(1, value))
    if (this.master && this.context)
      this.master.gain.setTargetAtTime(this.level ** 2, this.context.currentTime, 0.008)
    this.onChange()
  }

  private notify(status: Status) {
    this.status = status
    this.onChange()
  }

  private async decode(ctx: AudioContext, url: string) {
    const request = new AbortController()
    this.download = request
    const response = await fetch(url, { signal: request.signal })
    if (!response.ok) throw new Error("Unable to load the performance")
    const audio = await ctx.decodeAudioData(await response.arrayBuffer())
    request.signal.throwIfAborted()
    if (Math.abs(audio.duration - this.duration) > 0.1)
      throw new Error("Audio and score lengths disagree")
    return audio
  }

  /** Run inside the play gesture, including a selection in the gallery. */
  async unlock() {
    if (!this.context || this.context.state === "closed") {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
      if (session) session.type = "playback"
      const ctx = new AudioContext({ latencyHint: "interactive" })
      this.context = ctx
      this.master = ctx.createGain()
      this.master.gain.value = this.level ** 2
      this.master.connect(ctx.destination)
      this.buffer = undefined
      ctx.onstatechange = () => {
        if (ctx.state !== "running" && this.status === "playing") this.pause()
      }
    }
    await this.context.resume()
    return this.context
  }

  async play() {
    if (!this.track || this.status === "playing" || this.status === "loading") return
    const request = ++this.generation
    if (this.offset >= this.duration) this.offset = 0
    this.notify("loading")
    try {
      const ctx = await this.unlock()
      if (request !== this.generation) return
      if (!this.buffer) {
        const loading = this.decode(ctx, this.track.audio)
        this.buffer = loading
        // A cancelled request can still fail before the listener tries again.
        loading.catch(() => {
          if (loading === this.buffer) this.buffer = undefined
        })
      }
      const audio = await this.buffer
      if (request !== this.generation) return
      this.begin(audio, this.repeat)
      this.notify("playing")
    } catch (error) {
      if (request !== this.generation) return
      console.error(error)
      this.buffer = undefined
      this.notify("error")
    }
  }

  pause() {
    if (this.status !== "loading" && this.status !== "playing") return
    this.generation++
    this.offset = this.time
    this.silence()
    this.notify("paused")
  }

  seek(time: number) {
    this.offset = Math.min(this.duration, Math.max(0, time))
    // Native range inputs can round down by a fraction of a sample.
    if (this.duration - this.offset < 1 / 48000) {
      this.offset = this.duration
      this.generation++
      this.silence()
      this.notify("ended")
    } else if (this.voice?.source.buffer) {
      this.begin(this.voice.source.buffer, this.repeat)
      this.onChange()
    } else if (this.status === "ended") this.notify("paused")
    else this.onChange()
  }

  /** Check on the audible clock, never source.onended (the output device can
   * still have a queue). Audio and native looping keep running between frames. */
  tick() {
    const t = this.time
    if (this.voice && t >= this.duration && !this.repeat) {
      this.offset = this.duration
      this.silence()
      this.notify("ended")
    }
    return t
  }

  private silence() {
    if (!this.voice || !this.context) return
    const { gain, source } = this.voice
    this.voice = undefined
    const now = this.context.currentTime
    gain.gain.cancelScheduledValues(now)
    gain.gain.setValueAtTime(gain.gain.value, now)
    gain.gain.linearRampToValueAtTime(0, now + 0.006)
    source.stop(now + 0.006)
  }

  private begin(buffer: AudioBuffer, loop: boolean) {
    if (!this.context || !this.master) return
    this.silence()
    const ctx = this.context
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    const start = ctx.currentTime + START_LEAD
    source.buffer = buffer
    const trim = priming(buffer.duration, this.duration)
    source.loopStart = trim
    source.loopEnd = trim + this.duration
    source.loop = loop
    source.connect(gain).connect(this.master)
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(1, start + (this.offset === 0 ? 0.0007 : 0.005))
    source.onended = () => {
      source.disconnect()
      gain.disconnect()
    }
    source.start(start, this.offset + trim)
    this.voice = { source, gain, start }
  }
}
