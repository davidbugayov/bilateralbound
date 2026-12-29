'use strict'

function createViewerSetup(sessionId, { soundMode, playTestSound }) {
  const panel = document.getElementById('viewerSetup')
  const details = panel.querySelector('details')
  const skip = document.getElementById('viewerSetupSkip')
  let skipped = false
  skip.addEventListener('click', () => {
    skipped = true
    panel.hidden = true
  })
  const sound = document.getElementById('viewerSetupSound')
  const confirm = document.getElementById('viewerSetupConfirm')
  const feedback = document.getElementById('viewerSetupFeedback')
  const success = document.getElementById('viewerSetupSuccess')
  const error = document.getElementById('viewerSetupError')
  let checked = false
  let started = false

  const reported = new Set()
  function reportVisibility() {
    if (panel.hidden || document.hidden || started) return
    const rect = panel.getBoundingClientRect()
    if (
      !rect.width ||
      !rect.height ||
      rect.bottom <= 0 ||
      rect.top >= globalThis.innerHeight
    )
      return
    const stage = details.open ? 'opened' : 'shown'
    if (reported.has(stage)) return
    reported.add('shown')
    reported.add(stage)
    void globalThis
      .csrfFetch(`/api/session/${sessionId}/viewer/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage })
      })
      .catch(() => {})
  }
  details.addEventListener('toggle', reportVisibility)
  document.addEventListener('visibilitychange', reportVisibility)

  const appearance = require('./setup-appearance')
  let visual
  let mode = soundMode()
  let tested = false
  let revision = 0
  let pending = false
  let testing = false
  function render() {
    sound.hidden = !mode
    panel.classList.toggle('is-ready', checked)
    panel.classList.toggle('sound-tested', tested)
    sound.disabled = pending || checked || testing
    confirm.disabled = pending || testing || checked || Boolean(mode && !tested)
    document.getElementById('confirmVisual').hidden = Boolean(mode)
    document.getElementById('confirmAudio').hidden = !mode
    skip.disabled = pending
    skip.hidden = checked
  }
  sound.addEventListener('click', async () => {
    const current = revision
    testing = true
    render()
    let played = false
    try {
      played = await playTestSound()
    } catch {
      played = false
    }
    if (revision !== current || started) return
    testing = false
    tested = played
    feedback.hidden = played
    success.hidden = error.hidden = true
    document.getElementById('setupSoundError').hidden = played
    render()
  })

  async function notifyTherapist() {
    try {
      const response = await globalThis.csrfFetch(
        `/api/session/${sessionId}/viewer/check`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ soundType: mode })
        }
      )
      return response.ok
    } catch {
      return false
    }
  }

  confirm.addEventListener('click', async () => {
    const current = revision
    pending = true
    render()
    const delivered = await notifyTherapist()
    if (revision !== current || started) return
    checked = delivered
    pending = false
    render()
    document.getElementById('setupSoundError').hidden = true
    feedback.hidden = false
    success.hidden = !checked
    error.hidden = checked
  })

  return {
    update({ connected, paused, state }) {
      if (paused === false) started = true
      const wasHidden = panel.hidden
      panel.hidden = !connected || started || skipped
      if (wasHidden && !panel.hidden) requestAnimationFrame(reportVisibility)
      if (started) return
      const next = state ? appearance(state) : visual
      if (!connected || mode !== soundMode() || next !== visual) {
        if (state?.radius)
          panel.style.setProperty('--setup-radius', state.radius + 'px')
        visual = next
        revision++
        mode = soundMode()
        testing = pending = checked = tested = false
        feedback.hidden = true
      }
      render()
    },
    notifyOnReconnect() {
      if (checked && !started) void notifyTherapist()
    }
  }
}

module.exports = createViewerSetup
