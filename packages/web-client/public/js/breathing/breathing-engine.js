'use strict'

const breathingPatterns = {
  478: [4, 7, 8, 0],
  box: [4, 4, 4, 4],
  equal: [5, 0, 5, 0],
  long: [4, 0, 6, 0]
}

class BreathingEngine {
  constructor(method, beatMs, durationIndex, custom, cycles) {
    this.pattern = method === 'custom' ? custom : breathingPatterns[method]
    this.beat = beatMs
    this.cycle = this.pattern.reduce((a, b) => a + b) * beatMs
    this.cycles =
      method === '478'
        ? [2, 4, 6, 8][durationIndex]
        : Math.max(
            1,
            Math.round(([1, 3, 5, 10][durationIndex] * 60000) / this.cycle)
          )
    if (cycles)
      this.cycles = Math.min(
        method === '478' ? 8 : 120,
        Math.max(1, Math.round(cycles))
      )
    this.duration = this.cycle * this.cycles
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
