'use strict'

const epoch = () => performance.timeOrigin + performance.now()

class SessionClock {
  constructor() {
    this.samples = []
    this.offset = null
    this.poor = false
  }

  sample(sent, server, received = epoch()) {
    const rtt = received - sent
    if (!Number.isFinite(rtt) || rtt < 0 || !Number.isFinite(server))
      return null
    this.samples.push({ rtt, offset: server + 0.5 - (sent + rtt / 2) })
    if (this.samples.length > 9) this.samples.shift()
    const recent = this.samples.slice(-4)
    if (recent.length >= 3) {
      const late = recent.filter((s) => s.rtt >= 300).length
      if (late >= 2) this.poor = true
      else if (!late) this.poor = false
    }
    const fast = this.samples
      .filter((s) => s.rtt < 2000)
      .sort((a, b) => a.rtt - b.rtt)
    if (fast.length) {
      // A single unusually short round trip can still be asymmetric.
      const offsets = fast
        .slice(0, 5)
        .filter((s) => s.rtt <= fast[0].rtt + 10)
        .map((s) => s.offset)
        .sort((a, b) => a - b)
      const mid = Math.floor(offsets.length / 2)
      this.offset = (offsets[mid] + offsets[offsets.length - 1 - mid]) / 2
    }
    return rtt
  }

  needsCalibration() {
    // At 150 ms RTT, asymmetric delivery alone can consume the 75 ms
    // playout buffer. Require two fast samples supporting the chosen offset.
    const reliable = this.samples.filter(
      ({ rtt, offset }) => rtt < 150 && Math.abs(offset - this.offset) <= 15
    )
    return reliable.length < 2
  }

  now() {
    return this.offset === null ? Date.now() : epoch() + this.offset
  }
}
module.exports = { SessionClock, epoch }
