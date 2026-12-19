'use strict'
/* exported practiceAudio */
function practiceAudio(options, cueKey, report) {
  // Relative levels measured from the mastered 48-second loops.
  const levels = {
    forest: 0.64,
    rain: 0.86,
    waves: 0.8,
    birds: 0.55,
    fire: 1,
    stream: 0.72,
    music: 0.7,
    bowls: 0.76
  }
  const tracks = Object.keys(levels)
  if (!tracks.includes(options.track)) options.track = ''
  let context, current, loading, cue, guideSource
  const buffers = new Map()
  function unlock() {
    if (!window.AudioContext) return
    try {
      context ??= new window.AudioContext()
      if (context.state !== 'running') context.resume().catch(() => {})
      return context
    } catch {
      return null
    }
  }
  function stopBackground() {
    loading?.abort()
    loading = null
    if (!current) return
    const { source, volume } = current
    current = null
    const t = context.currentTime
    volume.gain.setTargetAtTime(0, t, 0.045)
    source.stop(t + 0.25)
  }
  let expansion = 1
  function breathe(value) {
    expansion = value
    if (current) current.swell.gain.value = 0.5 + 0.5 * value
  }
  function setLevel() {
    if (cue)
      cue.gain.setTargetAtTime(
        options[cueKey()] / 100,
        context.currentTime,
        0.015
      )
    if (!current) return
    current.volume.gain.setTargetAtTime(
      (options.background / 100) * levels[current.track],
      context.currentTime,
      0.04
    )
  }
  async function play(remaining) {
    const track = options.track
    stopBackground()
    if (!track || !options.background) {
      report('')
      return
    }
    const ctx = unlock()
    if (!ctx) {
      report('unavailable')
      return
    }
    const request = new window.AbortController()
    loading = request
    try {
      if (!buffers.has(track)) {
        report('loading')
        const response = await fetch(
          '/sounds/breathing/' + track + '.mp3?v=1',
          { signal: request.signal }
        )
        if (!response.ok) throw Error('audio')
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
        if (request.signal.aborted) return
        buffers.clear()
        buffers.set(track, buffer)
      }
      const seconds = remaining()
      if (request.signal.aborted || seconds <= 0) return
      const source = ctx.createBufferSource()
      source.buffer = buffers.get(track)
      source.loop = true
      const volume = ctx.createGain()
      const envelope = ctx.createGain()
      const swell = ctx.createGain()
      swell.gain.value = 0.5 + 0.5 * expansion
      source
        .connect(volume)
        .connect(swell)
        .connect(envelope)
        .connect(ctx.destination)
      const now = ctx.currentTime
      volume.gain.value = 0
      envelope.gain.setValueAtTime(0, now)
      envelope.gain.linearRampToValueAtTime(
        1,
        now + Math.min(0.65, seconds / 3)
      )
      envelope.gain.setValueAtTime(1, now + seconds - Math.min(3, seconds / 2))
      envelope.gain.linearRampToValueAtTime(0, now + seconds)
      current = { track, source, volume, swell }
      setLevel()
      source.start(now)
      source.stop(now + seconds)
      source.onended = () => {
        if (current?.source === source) current = null
      }
      report(ctx.state === 'suspended' ? 'unlock' : '')
    } catch {
      if (!request.signal.aborted) report('unavailable')
    } finally {
      if (loading === request) loading = null
    }
  }
  function stopCue() {
    if (!cue) return
    const now = context.currentTime
    cue.gain.cancelScheduledValues(now)
    cue.gain.setTargetAtTime(0, now, 0.007)
    if (guideSource) guideSource.onended = null
    guideSource?.stop(now + 0.04)
    guideSource = null
    cue = null
  }
  function tone(hz) {
    const seconds = 0.65
    const peak = 0.15
    stopCue()
    if (!options[cueKey()] || !unlock()) return
    const t = context.currentTime
    const oscillator = context.createOscillator()
    const envelope = context.createGain()
    cue = context.createGain()
    cue.gain.value = options[cueKey()] / 100
    oscillator.frequency.value = hz
    envelope.gain.setValueAtTime(0, t)
    envelope.gain.linearRampToValueAtTime(peak, t + 0.025)
    envelope.gain.exponentialRampToValueAtTime(peak * 0.25, t + seconds * 0.55)
    envelope.gain.exponentialRampToValueAtTime(0.0001, t + seconds)
    oscillator.connect(envelope).connect(cue).connect(context.destination)
    oscillator.start(t)
    oscillator.stop(t + seconds)
  }
  // Render once per phase and tempo. A resumed phase starts at its original offset.
  const guides = new Map()
  function guideBuffer(phase, beats, beatMs) {
    const cached = guides.get(phase)
    if (cached?.beats === beats && cached.beatMs === beatMs)
      return cached.buffer
    const rate = 24000
    const stride = (rate * beatMs) / 1000
    const buffer = context.createBuffer(1, beats * stride, rate)
    const samples = buffer.getChannelData(0)
    const hz = [659.26, 587.33, 554.37, 493.88][phase]
    const hold = phase === 1 || phase === 3
    const inhale = phase === 0
    const peak = inhale ? 0.58 : hold ? 0.18 : 0.32
    let low = 0
    let high = 0
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate
      const x = i / samples.length
      const angle = 2 * Math.PI * hz * t
      const fade = Math.min(1, t / 0.08, (samples.length - i) / (rate * 0.14))
      const swell =
        x < peak
          ? Math.sin((Math.PI * x) / (2 * peak))
          : Math.exp((-(hold ? 2.2 : 1.8) * (x - peak)) / (1 - peak))
      const pulse = 0.86 + 0.14 * Math.cos((2 * Math.PI * i) / stride)
      const bell =
        Math.sin(angle) +
        0.25 * Math.sin(angle * 2.002) +
        0.17 * Math.sin(angle * 4.985) +
        0.12 * Math.sin(angle * 5.013)
      const noise = Math.random() * 2 - 1
      high += 0.55 * (noise - high)
      low += 0.16 * (noise - low)
      const air = (high - low) * (hold ? 0 : inhale ? 1.7 * (1 - x) : 0.8)
      samples[i] = 0.13 * fade * pulse * (bell * (0.12 + 0.88 * swell) + air)
    }
    guides.set(phase, { beats, beatMs, buffer })
    return buffer
  }
  function guide({ phase, remainingMs, beats, beatMs }, onended = null) {
    stopCue()
    if (!options[cueKey()] || !unlock()) return
    const source = context.createBufferSource()
    guideSource = source
    source.onended = onended
    source.buffer = guideBuffer(phase, beats, beatMs)
    cue = context.createGain()
    const t = context.currentTime
    cue.gain.setValueAtTime(0, t)
    cue.gain.linearRampToValueAtTime(options[cueKey()] / 100, t + 0.015)
    source.connect(cue).connect(context.destination)
    source.start(t, Math.max(0, source.buffer.duration - remainingMs / 1000))
  }
  function stop() {
    stopBackground()
    report('')
    stopCue()
    expansion = 1
  }
  return {
    get blocked() {
      return context?.state === 'suspended' || context?.state === 'interrupted'
    },
    tracks,
    unlock,
    play,
    setLevel,
    stop,
    tone,
    guide,
    breathe
  }
}
