import type { Cue, Sound } from "./sounds.ts"

/**
 * Every sound is made here with Web Audio, so there are no files to load.
 * Frequencies are in hertz and times in seconds.
 */

const VOLUME = 0.7
/** A cue older than this when the browser allows sound is dropped. */
const STALE_MS = 300

interface Out {
  readonly context: BaseAudioContext
  readonly to: AudioNode
}

const noises = new WeakMap<BaseAudioContext, AudioBuffer>()

const noiseOf = (context: BaseAudioContext): AudioBuffer => {
  const made = noises.get(context)
  if (made !== undefined) return made
  const buffer = context.createBuffer(
    1,
    context.sampleRate * 3,
    context.sampleRate
  )
  const samples = buffer.getChannelData(0)
  for (let index = 0; index < samples.length; index++) {
    samples[index] = Math.random() * 2 - 1
  }
  noises.set(context, buffer)
  return buffer
}

/** Rises to `gain` over `attack`, then fades until `length` is up. */
const envelope = (
  { context, to }: Out,
  at: number,
  options: {
    readonly gain: number
    readonly length: number
    readonly attack?: number
    /** How long it stays at full volume before it fades. */
    readonly hold?: number
  }
): GainNode => {
  const node = context.createGain()
  const peak = at + (options.attack ?? 0.004)
  node.gain.setValueAtTime(0, at)
  node.gain.linearRampToValueAtTime(options.gain, peak)
  node.gain.setValueAtTime(options.gain, peak + (options.hold ?? 0))
  node.gain.exponentialRampToValueAtTime(0.0001, at + options.length)
  node.connect(to)
  return node
}

const tone = (
  out: Out,
  at: number,
  options: {
    readonly from: number
    readonly to?: number
    readonly type?: OscillatorType
    readonly gain: number
    readonly length: number
    readonly attack?: number
    readonly hold?: number
  }
): OscillatorNode => {
  const source = out.context.createOscillator()
  source.type = options.type ?? "sine"
  source.frequency.setValueAtTime(options.from, at)
  if (options.to !== undefined) {
    source.frequency.exponentialRampToValueAtTime(
      options.to,
      at + options.length
    )
  }
  source.connect(envelope(out, at, options))
  source.start(at)
  source.stop(at + options.length)
  return source
}

const hiss = (
  out: Out,
  at: number,
  options: {
    readonly filter: BiquadFilterType
    readonly from: number
    readonly to?: number
    readonly q?: number
    readonly gain: number
    readonly length: number
    readonly attack?: number
    readonly hold?: number
  }
): void => {
  const { context } = out
  const source = context.createBufferSource()
  source.buffer = noiseOf(context)
  source.loop = true
  const filter = context.createBiquadFilter()
  filter.type = options.filter
  filter.Q.value = options.q ?? 0.7
  filter.frequency.setValueAtTime(options.from, at)
  if (options.to !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      options.to,
      at + options.length
    )
  }
  source.connect(filter).connect(envelope(out, at, options))
  // Starting anywhere in the noise keeps repeats from sounding identical.
  source.start(at, Math.random() * 2)
  source.stop(at + options.length)
}

/** A referee's whistle: two close notes, shaken by the pea. */
const whistle = (out: Out, at: number, length: number): void => {
  const { context } = out
  const pea = context.createOscillator()
  pea.frequency.value = 34
  const depth = context.createGain()
  depth.gain.value = 110
  pea.connect(depth)
  for (const from of [2350, 2480]) {
    const note = tone(out, at, {
      from,
      gain: 0.09,
      length,
      attack: 0.015,
      hold: length * 0.7
    })
    depth.connect(note.frequency)
  }
  pea.start(at)
  pea.stop(at + length)
  hiss(out, at, {
    filter: "bandpass",
    from: 2400,
    q: 3,
    gain: 0.05,
    length,
    attack: 0.015,
    hold: length * 0.7
  })
}

const melody = (
  out: Out,
  at: number,
  notes: ReadonlyArray<number>,
  gap: number,
  gain: number
): void =>
  notes.forEach((from, index) => {
    const last = index === notes.length - 1
    tone(out, at + index * gap, {
      from,
      type: "triangle",
      gain,
      length: last ? gap * 4 : gap * 1.8,
      attack: 0.01
    })
  })

const sounds: Record<Sound, (out: Out, at: number) => void> = {
  Select: (out, at) =>
    tone(out, at, { from: 620, to: 760, gain: 0.14, length: 0.06 }),
  Step: (out, at) => {
    tone(out, at, { from: 260, to: 130, gain: 0.45, length: 0.09 })
    hiss(out, at, { filter: "bandpass", from: 1500, gain: 0.16, length: 0.04 })
  },
  Kick: (out, at) => {
    tone(out, at, { from: 190, to: 65, gain: 0.7, length: 0.14 })
    hiss(out, at, { filter: "lowpass", from: 1800, gain: 0.22, length: 0.05 })
  },
  Shot: (out, at) => {
    tone(out, at, { from: 210, to: 45, gain: 0.8, length: 0.22 })
    hiss(out, at, { filter: "lowpass", from: 3000, gain: 0.4, length: 0.08 })
  },
  Trap: (out, at) =>
    tone(out, at, { from: 170, to: 90, gain: 0.45, length: 0.08 }),
  Thud: (out, at) => {
    tone(out, at, { from: 130, to: 50, gain: 0.6, length: 0.16 })
    hiss(out, at, { filter: "lowpass", from: 900, gain: 0.4, length: 0.1 })
  },
  Tackle: (out, at) => {
    hiss(out, at, {
      filter: "bandpass",
      from: 2200,
      to: 500,
      gain: 0.35,
      length: 0.2,
      attack: 0.03
    })
    tone(out, at + 0.06, { from: 150, to: 45, gain: 0.6, length: 0.18 })
  },
  Dodge: (out, at) =>
    hiss(out, at, {
      filter: "bandpass",
      from: 700,
      to: 3200,
      q: 1.5,
      gain: 0.5,
      length: 0.24,
      attack: 0.1
    }),
  Net: (out, at) =>
    hiss(out, at, {
      filter: "highpass",
      from: 2600,
      gain: 0.22,
      length: 0.3,
      attack: 0.02
    }),
  Cheer: (out, at) => {
    hiss(out, at, {
      filter: "bandpass",
      from: 650,
      to: 1000,
      gain: 0.5,
      length: 2.6,
      attack: 0.3,
      hold: 0.7
    })
    hiss(out, at, {
      filter: "bandpass",
      from: 1700,
      gain: 0.18,
      length: 2.2,
      attack: 0.4,
      hold: 0.5
    })
  },
  Horn: (out, at) => {
    tone(out, at, {
      from: 174.6,
      to: 168,
      type: "sawtooth",
      gain: 0.2,
      length: 1.35,
      attack: 0.04,
      hold: 0.85
    })
    tone(out, at, {
      from: 220,
      to: 212,
      type: "sawtooth",
      gain: 0.14,
      length: 1.35,
      attack: 0.04,
      hold: 0.85
    })
    hiss(out, at, {
      filter: "lowpass",
      from: 750,
      gain: 0.2,
      length: 1.5,
      attack: 0.06,
      hold: 0.9
    })
  },
  Groan: (out, at) =>
    hiss(out, at, {
      filter: "bandpass",
      from: 620,
      to: 260,
      q: 1.4,
      gain: 0.4,
      length: 1.1,
      attack: 0.15,
      hold: 0.15
    }),
  Rally: (out, at) => melody(out, at, [392, 523, 659], 0.09, 0.2),
  Promote: (out, at) => melody(out, at, [523, 659, 784, 1047], 0.09, 0.2),
  Turn: (out, at) => melody(out, at, [440, 587], 0.08, 0.09),
  Whistle: (out, at) => whistle(out, at, 0.45),
  HalfTime: (out, at) => {
    whistle(out, at, 0.25)
    whistle(out, at + 0.35, 0.7)
  },
  FullTime: (out, at) => {
    whistle(out, at, 0.22)
    whistle(out, at + 0.32, 0.22)
    whistle(out, at + 0.64, 0.9)
  },
  Win: (out, at) => {
    melody(out, at, [523, 659, 784, 1047], 0.15, 0.24)
    sounds.Cheer(out, at)
  },
  Lose: (out, at) => melody(out, at, [392, 370, 349, 294], 0.24, 0.2)
}

/** Puts cues on a context's clock. Also works on an `OfflineAudioContext`. */
export const schedule = (
  out: Out,
  cues: ReadonlyArray<Cue>,
  start: number
): void => {
  for (const { at, sound } of cues) sounds[sound](out, start + at / 1000)
}

let context: AudioContext | undefined
let volume: GainNode | undefined

/** Does nothing where there is no Web Audio, such as in a test. */
export const playCues = (cues: ReadonlyArray<Cue>): void => {
  if (typeof AudioContext === "undefined") return
  const audio = context ??= new AudioContext()
  const play = () => {
    if (volume === undefined) {
      volume = audio.createGain()
      volume.gain.value = VOLUME
      // Keeps a shot, the net and the crowd together from clipping.
      volume.connect(audio.createDynamicsCompressor())
        .connect(audio.destination)
    }
    schedule({ context: audio, to: volume }, cues, audio.currentTime + 0.01)
  }
  if (audio.state === "running") return play()
  // Browsers hold sound back until the page is used, and phones after a call.
  const asked = performance.now()
  audio.resume().then(
    () => {
      if (performance.now() - asked < STALE_MS) play()
    },
    () => undefined
  )
}

/** Cuts off whatever is playing or still to come. */
export const silence = (): void => {
  if (context === undefined || volume === undefined) return
  volume.gain.setTargetAtTime(0, context.currentTime, 0.02)
  volume = undefined
}
