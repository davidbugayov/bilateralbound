'use strict'
/* exported practiceAudio */
function practiceAudio(options, report) {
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
  let context, current, loading, cue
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
      cue.gain.setTargetAtTime(options.cues / 100, context.currentTime, 0.015)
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
    cue.gain.setTargetAtTime(0, now, 0.007)
    cue = null
  }
  function tone(hz, endHz = hz, seconds = 0.75) {
    stopCue()
    if (!options.cues || !unlock() || seconds <= 0) return
    const t = context.currentTime
    const oscillator = context.createOscillator()
    const envelope = context.createGain()
    cue = context.createGain()
    cue.gain.value = options.cues / 100
    oscillator.frequency.setValueAtTime(hz, t)
    oscillator.frequency.linearRampToValueAtTime(endHz, t + seconds)
    const peak = hz === endHz ? 0.15 : 0.12
    envelope.gain.setValueAtTime(0, t)
    envelope.gain.linearRampToValueAtTime(peak, t + Math.min(0.04, seconds / 3))
    if (hz === endHz) {
      envelope.gain.exponentialRampToValueAtTime(0.0001, t + seconds)
    } else {
      envelope.gain.setValueAtTime(
        peak,
        t + seconds - Math.min(0.15, seconds / 3)
      )
      envelope.gain.linearRampToValueAtTime(0, t + seconds)
    }
    oscillator.connect(envelope).connect(cue).connect(context.destination)
    oscillator.start(t)
    oscillator.stop(t + seconds)
  }
  function guide({ phase, expansion, remainingMs }) {
    const seconds = remainingMs / 1000
    if (phase === 0 || phase === 2) {
      tone(220 + 220 * expansion, phase === 0 ? 440 : 220, seconds)
    } else {
      tone(330, 330, Math.min(0.75, seconds))
    }
  }
  const prompts = new Map()
  let spoken,
    generation = 0
  function prompt(phase) {
    if (!prompts.has(phase)) {
      const lang = document.documentElement.lang
      const request = fetch(
        '/sounds/breathing/voice/' + lang + '/' + phase + '.mp3?v=1'
      )
        .then(async (response) => {
          if (!response.ok) throw Error('voice')
          return context.decodeAudioData(await response.arrayBuffer())
        })
        .catch(() => {
          prompts.delete(phase)
          return null
        })
      prompts.set(phase, request)
    }
    return prompts.get(phase)
  }
  function prepareVoice() {
    if (!unlock()) return
    for (const phase of ['inhale', 'hold', 'exhale']) prompt(phase)
  }
  function stopVoice() {
    generation++
    spoken?.stop()
    spoken = null
  }
  async function speak(phase) {
    stopVoice()
    if (!options.voice || !options.speech) return
    const ctx = unlock()
    if (!ctx) return report('unavailable')
    const request = generation
    const buffer = await prompt(phase)
    // A slow download must never announce an earlier phase after pause or stop.
    if (request !== generation || !options.voice || !options.speech) return
    if (!buffer) return report('unavailable')
    if (ctx.state !== 'running') return report('unlock')
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    gain.gain.value = options.speech / 100
    source.buffer = buffer
    source.connect(gain).connect(ctx.destination)
    spoken = source
    source.onended = () => {
      if (spoken === source) spoken = null
    }
    source.start()
  }
  function stop() {
    stopBackground()
    report('')
    stopVoice()
    stopCue()
    expansion = 1
  }
  return {
    tracks,
    unlock,
    play,
    setLevel,
    stop,
    tone,
    guide,
    breathe,
    prepareVoice,
    speak
  }
}
