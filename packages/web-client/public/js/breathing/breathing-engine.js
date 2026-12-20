'use strict'

const breathingPatterns = {
  478: [4, 7, 8, 0],
  box: [4, 4, 4, 4],
  equal: [5, 0, 5, 0],
  long: [4, 0, 6, 0],
  belly: [1, 0, 1, 0]
}

class BreathingEngine {
  static maxMinutes = 60

  static rhythms = { fast: 3750, moderate: 4362, slow: 5000 }

  constructor(
    method,
    beatMs,
    { custom, minutes, cycles, rhythm, fitTime = false } = {}
  ) {
    if (method === 'belly')
      beatMs =
        BreathingEngine.rhythms[rhythm] || BreathingEngine.rhythms.moderate
    this.pattern = method === 'custom' ? custom : breathingPatterns[method]
    this.beat = beatMs
    this.cycle = this.pattern.reduce((a, b) => a + b) * beatMs
    this.fitTime = fitTime
    this.maxCycles = Math.max(
      120,
      this.cyclesFor(BreathingEngine.maxMinutes, false)
    )
    this.cycles = cycles
      ? Math.min(this.maxCycles, Math.max(1, Math.round(cycles)))
      : this.cyclesFor(minutes || 3)
    this.duration = this.cycle * this.cycles
  }

  cyclesFor(minutes, fit = this.fitTime) {
    const cycles = (minutes * 60000) / this.cycle
    return Math.max(1, fit ? Math.floor(cycles) : Math.ceil(cycles))
  }

  at(elapsed) {
    if (elapsed >= this.duration) return { done: true, completed: this.cycles }
    let offset = elapsed % this.cycle
    for (const [phase, beats] of this.pattern.entries()) {
      const length = beats * this.beat
      if (offset < length) {
        const fraction = offset / length
        return {
          phase,
          beats,
          beatMs: this.beat,
          remainingMs: length - offset,
          count: Math.ceil((length - offset) / this.beat),
          expansion: [fraction, 1, 1 - fraction, 0][phase],
          completed: Math.floor(elapsed / this.cycle)
        }
      }
      offset -= length
    }
  }
}

class MeditationEngine {
  constructor(steps, minutes, method) {
    this.steps = steps
    this.duration = minutes * 60000
    // Keep the longer quiet intervals of the 20-minute practice and allow time to return.
    if (method === 'night') this.starts = [0, 94000, 320000, 502000]
    if (method === 'shavasana' && minutes >= 3) {
      this.starts = [0, 60, 197, 442, 635, 724, 826, 1170].map((second) =>
        Math.round((second * this.duration) / 1200)
      )
      this.starts[1] = Math.max(15000, this.starts[1])
      this.starts[7] = Math.min(this.duration - 15000, this.starts[7])
    }
  }

  at(elapsed) {
    if (elapsed >= this.duration) return { done: true }
    const phase = this.starts
      ? this.starts.findLastIndex((start) => start <= elapsed)
      : Math.floor((elapsed * this.steps.length) / this.duration)
    return { phase, prompt: this.steps[phase] }
  }
}

BreathingEngine.Meditation = MeditationEngine

if (typeof module !== 'undefined') module.exports = BreathingEngine
