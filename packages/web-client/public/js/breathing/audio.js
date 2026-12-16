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
  function setLevel() {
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
      source.connect(volume).connect(envelope).connect(ctx.destination)
      const now = ctx.currentTime
      volume.gain.value = 0
      envelope.gain.setValueAtTime(0, now)
      envelope.gain.linearRampToValueAtTime(
        1,
        now + Math.min(0.65, seconds / 3)
      )
      envelope.gain.setValueAtTime(1, now + seconds - Math.min(3, seconds / 2))
      envelope.gain.linearRampToValueAtTime(0, now + seconds)
      current = { track, source, volume }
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
  function tone(hz) {
    if (!options.cues || !unlock() || context.state === 'suspended') return
    const t = context.currentTime
    const oscillator = context.createOscillator()
    const volume = context.createGain()
    oscillator.frequency.value = hz
    volume.gain.setValueAtTime(0, t)
    volume.gain.linearRampToValueAtTime(0.0015 * options.cues, t + 0.04)
    volume.gain.exponentialRampToValueAtTime(0.0001, t + 0.7)
    oscillator.connect(volume).connect(context.destination)
    cue?.gain.setTargetAtTime(0, t, 0.01)
    cue = volume
    oscillator.start(t)
    oscillator.stop(t + 0.75)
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
    if (cue) {
      cue.gain.cancelScheduledValues(context.currentTime)
      cue.gain.setTargetAtTime(0, context.currentTime, 0.01)
      cue = null
    }
  }
  return { tracks, unlock, play, setLevel, stop, tone, prepareVoice, speak }
}
