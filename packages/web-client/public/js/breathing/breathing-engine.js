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

  constructor(method, beatMs, { custom, minutes, cycles, rhythm } = {}) {
    if (method === 'belly')
      beatMs =
        BreathingEngine.rhythms[rhythm] || BreathingEngine.rhythms.moderate
    this.pattern = method === 'custom' ? custom : breathingPatterns[method]
    this.beat = beatMs
    this.cycle = this.pattern.reduce((a, b) => a + b) * beatMs
    this.maxCycles = Math.max(120, this.cyclesFor(BreathingEngine.maxMinutes))
    this.cycles = cycles
      ? Math.min(this.maxCycles, Math.max(1, Math.round(cycles)))
      : this.cyclesFor(minutes || 3)
    this.duration = this.cycle * this.cycles
  }

  cyclesFor(minutes) {
    return Math.max(1, Math.ceil((minutes * 60000) / this.cycle))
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

if (typeof module !== 'undefined') module.exports = BreathingEngine
